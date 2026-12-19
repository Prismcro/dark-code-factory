import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { gunzipSync } from "node:zlib"
import { applyUnifiedDiff } from "../src/demo/applyDiff.ts"
import { completeAnthropic } from "../src/demo/provider.ts"
import { parseReviewDecision } from "../src/demo/reviewer.ts"
import { buildWriterMessages, extractDiffs } from "../src/demo/writer.ts"
import { parseHoldoutLines, validateHoldoutCommands } from "../src/holdout/commands.ts"
import { buildCandidate } from "../src/pilot/build.ts"
import type { PlanGap } from "../src/pilot/build.ts"
import { branchName, checkoutTarget, digestBundle, exportTree, git, makeJobClient, required } from "../src/pilot/job-client.ts"
import { checkPaths } from "../src/pilot/path-gate.ts"
import { withPilotTarget } from "../src/pilot/target-runtime.ts"

const decode = (bytes: Uint8Array | null) => bytes ? new TextDecoder().decode(bytes) : ""

function usage(value: unknown): number {
  const u = value as Record<string, unknown> | null
  const names = ["input_tokens", "output_tokens", "cache_read_input_tokens", "cache_creation_input_tokens"]
  const values = names.map((name, i) => u?.[name] ?? (i >= 2 ? 0 : null))
  if (values.some((n) => typeof n !== "number" || !Number.isSafeInteger(n) || n < 0)) throw new Error("Missing provider usage")
  return (values as number[]).reduce((a, b) => a + b, 0)
}

function sourceContext(repo: string) {
  const files = git(repo, ["ls-files", "-z"]).split("\0").filter(Boolean)
  let context = JSON.stringify(files.slice(0, 1000))
  for (const path of files) {
    if (context.length > 70_000 || !/\.(?:mjs|cjs|js|ts|jsx|tsx|json|py|rb|go|rs|md|html|css)$/.test(path) || path.includes("lock")) continue
    try { context += `\n${JSON.stringify(path)}:\n${git(repo, ["show", `HEAD:${path}`]).slice(0, 6000)}` } catch { /* ignore unreadable candidates */ }
  }
  return context
}

function category(text: string): PlanGap | undefined {
  return /^PLAN GAP:\s*(missing-done-when|missing-allowed-paths|contradictory-architecture)\s*$/m.exec(text)?.[1] as PlanGap | undefined
}

async function build(runId: string, outputDir: string, root: string) {
  const worker = makeJobClient(runId)
  const access = await worker.credentials()
  const repo = checkoutTarget(root, access, runId)
  const [specBytes, architectureBytes, handoff] = await Promise.all([
    worker.snapshot("spec"), worker.snapshot("architecture"), worker.snapshot("gzip"),
  ])
  if (!specBytes || !architectureBytes) throw new Error("Pilot has no writer snapshot")
  const extra = handoff ? decode(gunzipSync(handoff, { maxOutputLength: 32 * 1024 * 1024 })).slice(0, 24_000) : ""
  const trustedChecks = resolve("eval/pilot")
  const run = access.run
  let targetCount = 0
  function restoreCandidate(head: string) {
    // The checkout is private to this process. Stage generated files so a
    // restore removes even new ignored paths, without cleaning another tree.
    git(repo, ["add", "-f", "-A"])
    git(repo, ["restore", "--source", head, "--staged", "--worktree", "--", "."])
    git(repo, ["update-ref", "HEAD", head])
  }
  async function review(system: string, content: string) {
    return completeAnthropic({ system, messages: [{ role: "user", content }], model: required("PILOT_REVIEWER_MODEL") })
  }
  const outcome = await buildCandidate({ spec: decode(specBytes), architecture: decode(architectureBytes), checks: run.checks, cap: access.tokenCap }, {
    async report(stage, next, detail) { await worker.report(stage, next, { ...detail, tokens: (detail?.tokens ?? 0) + access.tokens }) },
    async write({ spec, architecture, plan, failure }) {
      const { system, messages } = buildWriterMessages({
        description: `${spec}\n\nArchitecture:\n${architecture}\n\n${extra ? `Optional handoff:\n${extra}` : ""}${failure ? `\nPrevious stage failure only:\n${failure.slice(0, 4000)}` : ""}`,
        doneWhen: plan.done.map((check) => check.kind === "http" ? `HTTP ${check.path}` : check.command).join("\n"),
        allowedPaths: plan.paths, cmds: [],
      }, sourceContext(repo))
      const result = await completeAnthropic({ system, messages, model: required("PILOT_WRITER_MODEL") })
      const tokens = usage(result.usage)
      const head = git(repo, ["rev-parse", "HEAD"]).trim()
      try {
        const patches = extractDiffs(result.text)
        if (!patches.length) return { ok: false, output: "Writer returned no patch", tokens }
        for (const patch of patches) {
          const applied = applyUnifiedDiff(repo, patch, plan.paths)
          if (!applied.ok) throw new Error("Writer patch failed validation")
        }
        git(repo, ["add", "-f", "-A"])
        git(repo, ["-c", "user.name=Dark Code Factory", "-c", "user.email=factory@users.noreply.github.com",
          "commit", "-qm", "Implement ShopUp task"])
        const gate = checkPaths(repo, access.baseSha, git(repo, ["rev-parse", "HEAD"]).trim(), plan.paths)
        if (!gate.ok) {
          // Restore the last accepted tree before another attempt.
          restoreCandidate(head)
          return { ...gate, tokens }
        }
        return { ok: true, output: "", tokens }
      } catch {
        restoreCandidate(head)
        return { ok: false, output: "Writer patch failed validation or did not make a change", tokens }
      }
    },
    async gate(paths) { return checkPaths(repo, access.baseSha, git(repo, ["rev-parse", "HEAD"]).trim(), paths) },
    async withTarget(use) {
      const target = join(root, `app-${++targetCount}`)
      exportTree(repo, git(repo, ["rev-parse", "HEAD"]).trim(), target)
      return withPilotTarget(target, trustedChecks, run, (check) => use({
        async visible(checks) {
          for (const item of checks) if (!await check(item, false)) return { ok: false, output: "Visible test failed" }
          return { ok: true, output: "Visible tests passed" }
        },
        async holdout() {
          const lines = parseHoldoutLines(decode(await worker.snapshot("holdout")))
          // The Worker has already validated this private snapshot against the
          // registry allowlist. It is not a writer/reviewer-provided command.
          const holdout = validateHoldoutCommands(lines, lines)
          if (!holdout.ok) return { ok: false, output: "Holdout check configuration invalid" }
          for (const item of holdout.checks) if (!await check(item, true)) return { ok: false, output: "Hidden acceptance failed" }
          return { ok: true, output: lines.length ? "Hidden acceptance passed" : "No hidden acceptance configured" }
        },
      }))
    },
    async review({ spec, architecture, results }) {
      const diff = git(repo, ["diff", "--no-ext-diff", `${access.baseSha}...HEAD`])
      const result = await review(
        "You are a clean-context code reviewer. Read the human plan, target diff and test summary. Do not review allowed paths. " +
        "End with exactly one of DECISION: APPROVE, DECISION: REQUEST_CHANGES, or PLAN GAP: contradictory-architecture.",
        `Spec:\n${spec}\n\nArchitecture:\n${architecture}\n\n${extra}\n\nDiff:\n${diff}\n\nTests:\n${results}`,
      )
      const gap = category(result.text)
      const decision = parseReviewDecision(result.text)
      return { approved: !gap && decision.event === "APPROVE", category: gap, output: decision.body, tokens: usage(result.usage) }
    },
    async diagnose({ spec, architecture, category: expected }) {
      const result = await review(`You are reviewing only the plan; no candidate has been executed. ` +
        `If this confirmed missing decision makes the plan unbuildable, end with PLAN GAP: ${expected}. Otherwise end with RETRY.`,
        `${spec}\n\n${architecture}`)
      return { category: category(result.text) === expected ? expected : undefined, tokens: usage(result.usage) }
    },
    async bundle() {
      mkdirSync(outputDir, { recursive: true })
      const file = join(outputDir, "candidate.bundle")
      const gitRef = `refs/heads/${branchName(runId, access.taskId)}`
      git(repo, ["bundle", "create", file, gitRef, `^${access.baseSha}`])
      const candidate = { baseSha: access.baseSha, headSha: git(repo, ["rev-parse", "HEAD"]).trim(), digest: digestBundle(file) }
      writeFileSync(join(outputDir, "candidate.json"), JSON.stringify(candidate))
      return candidate
    },
  })
  if (outcome !== "verify") throw new Error(`Pilot build stopped: ${outcome}`)
}

const [, , role, path] = process.argv
const temp = mkdtempSync(join(tmpdir(), "dcf-pilot-"))
try {
  if (role !== "build" || !path) throw new Error("Usage: pilot-job.ts build <bundle-directory>")
  await build(required("PILOT_RUN_ID"), resolve(path), temp)
} catch (error) {
  // Provider and Git errors may contain task bytes or other private details.
  console.error(error instanceof Error && error.message.startsWith("Pilot build stopped:")
    ? error.message : "Pilot job failed; the Worker will reconcile the last acknowledged stage")
  process.exitCode = 1
} finally {
  rmSync(temp, { recursive: true, force: true })
}
