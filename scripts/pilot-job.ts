import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"
import { gunzipSync } from "node:zlib"
import { applyUnifiedDiff } from "../src/demo/applyDiff.ts"
import { completeAnthropic } from "../src/demo/provider.ts"
import { parseReviewDecision } from "../src/demo/reviewer.ts"
import { buildWriterMessages, extractDiffs } from "../src/demo/writer.ts"
import { parseHoldoutLines, validateHoldoutCommands } from "../src/holdout/commands.ts"
import { githubApiVersion } from "../src/pilot/actions.ts"
import { buildCandidate } from "../src/pilot/build.ts"
import type { PlanGap } from "../src/pilot/build.ts"
import { branchName, checkoutTarget, digestBundle, exportTree, git, makeJobClient, required } from "../src/pilot/job-client.ts"
import { checkPaths } from "../src/pilot/path-gate.ts"
import { publishCandidate } from "../src/pilot/publish.ts"
import type { PilotPull } from "../src/pilot/publish.ts"
import { orphanMarker } from "../src/pilot/pull-recovery.ts"
import { sameCandidate } from "../src/pilot/run-api.ts"
import type { CandidateIdentity } from "../src/pilot/run-api.ts"
import { withPilotTarget } from "../src/pilot/target-runtime.ts"
import { verifyCandidate } from "../src/pilot/verify.ts"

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

function loadCandidate(dir: string): { file: string; identity: CandidateIdentity } {
  const file = join(dir, "candidate.bundle")
  const identity = JSON.parse(readFileSync(join(dir, "candidate.json"), "utf8")) as CandidateIdentity
  if (!sameCandidate(identity, identity) || identity.digest !== digestBundle(file)) throw new Error("Pilot artifact digest mismatch")
  return { file, identity }
}

function fetchCandidate(repo: string, file: string, branch: string, identity: CandidateIdentity) {
  git(repo, ["bundle", "verify", file])
  git(repo, ["fetch", "--no-tags", file, `refs/heads/${branch}`])
  if (git(repo, ["rev-parse", "FETCH_HEAD"]).trim() !== identity.headSha) throw new Error("Pilot bundle head mismatch")
  git(repo, ["merge-base", "--is-ancestor", identity.baseSha, identity.headSha])
}

async function verify(runId: string, dir: string, root: string) {
  const worker = makeJobClient(runId)
  const access = await worker.credentials()
  const stop = () => worker.report("VERIFY", "VERIFY", { tokens: access.tokens, stop: "verify_failed" })
  try {
    const { file, identity } = loadCandidate(dir)
    if (!sameCandidate(access.candidate, identity)) throw new Error("Pilot artifact is not the reported candidate")
    const repo = checkoutTarget(root, access, runId)
    fetchCandidate(repo, file, branchName(runId, access.taskId), identity)
    const [architecture, holdout] = await Promise.all([worker.snapshot("architecture"), worker.snapshot("holdout")])
    if (!architecture) throw new Error("Pilot verification has no plan")
    const passed = await verifyCandidate({
      actual: identity, expected: access.candidate!, architecture: decode(architecture), checks: access.run.checks, holdout: decode(holdout),
    }, {
      async paths(patterns) { return checkPaths(repo, identity.baseSha, identity.headSha, patterns).ok },
      async holdout(checks) {
        const target = join(root, "verified-app")
        exportTree(repo, identity.headSha, target)
        return withPilotTarget(target, resolve("eval/pilot"), access.run, async (check) => {
          for (const item of checks) if (!await check(item, true)) return false
          return true
        })
      },
      async report(passed, candidate) {
        if (!passed) return stop()
        await worker.report("VERIFY", "PUBLISH", { tokens: access.tokens, candidate })
      },
    })
    if (passed) {
      console.log(`Authoritative holdout passed for ${identity.headSha}`)
      return
    }
  } catch {
    await stop().catch(() => undefined)
  }
  throw new Error("Pilot verify failed")
}

async function publish(runId: string, dir: string, root: string) {
  const worker = makeJobClient(runId)
  const { file, identity } = loadCandidate(dir)
  const access = await worker.credentials(identity)
  try {
    if (!sameCandidate(access.candidate, identity)) throw new Error("Pilot artifact is not the verified candidate")
    const repo = checkoutTarget(root, access, runId)
    const branch = branchName(runId, access.taskId)
    fetchCandidate(repo, file, branch, identity)
    const architecture = await worker.snapshot("architecture")
    if (!architecture) throw new Error("Pilot publish has no plan")
    async function github(path: string, method = "GET", body?: object) {
      const response = await fetch(`https://api.github.com/repos/${access.repo}${path}`, {
        method, redirect: "error", signal: AbortSignal.timeout(20_000),
        headers: { Authorization: `Bearer ${access.token}`, Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": githubApiVersion, "Content-Type": "application/json" },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      if (!response.ok) throw new Error(`Pilot publish GitHub operation failed (${response.status})`)
      return response.json()
    }
    type RawPull = { number: number; html_url: string; state: string; head: { ref: string; sha: string; repo?: { full_name?: string } }; base: { ref: string } }
    function pull(pr: RawPull): PilotPull {
      if (pr.head.repo?.full_name !== access.repo) throw new Error("Pilot PR belongs to an unrelated head repo")
      return { number: pr.number, url: pr.html_url, state: pr.state, branch: pr.head.ref, base: pr.base.ref, headSha: pr.head.sha }
    }
    let replacedNumber: number | null = null
    const result = await publishCandidate({
      actual: identity, verified: access.candidate!, branch, base: access.baseBranch, architecture: decode(architecture), checks: access.run.checks,
    }, {
      async paths(patterns) { return checkPaths(repo, identity.baseSha, identity.headSha, patterns).ok },
      async inspectBranch() {
        const ref = git(repo, ["ls-remote", "--refs", "origin", `refs/heads/${branch}`], access.token).trim()
        return ref.split("\t")[0] || null
      },
      async push() { git(repo, ["push", "origin", `${identity.headSha}:refs/heads/${branch}`], access.token) },
      async findPullRequest() {
        const query = new URLSearchParams({ state: "all", head: `${access.repo.split("/")[0]}:${branch}`, base: access.baseBranch })
        const results = await github(`/pulls?${query}`) as RawPull[]
        if (results.length > 1) throw new Error("Ambiguous publish pull request")
        return results[0] ? pull(results[0]) : null
      },
      async beforeOpen() {
        const prior = access.priorPr
        if (!prior) return
        const earlier = pull(await github(`/pulls/${prior.number}`) as RawPull)
        if (earlier.url !== prior.url || earlier.headSha !== prior.headSha) throw new Error("Prior PR no longer matches the recorded handoff")
        if (earlier.state !== "open") return
        await github(`/issues/${prior.number}/comments`, "POST", {
          body: `Replaced by factory branch https://github.com/${access.repo}/tree/${branch}\n\n${orphanMarker(runId)}`,
        })
        await github(`/pulls/${prior.number}`, "PATCH", { state: "closed" })
        replacedNumber = prior.number
      },
      async openPullRequest() {
        return pull(await github("/pulls", "POST", {
          title: `ShopUp task ${access.taskId}`, body: `Factory run: ${runId}\nVerified commit: ${identity.headSha}`,
          head: branch, base: access.baseBranch, draft: false,
        }) as RawPull)
      },
      async afterOpen(pr) {
        if (replacedNumber) await github(`/issues/${replacedNumber}/comments`, "POST", { body: `Replacement PR: ${pr.url}` })
      },
    })
    await worker.publishOutcome({ headSha: result.headSha, prUrl: result.url, prNumber: result.number })
    console.log(`Published verified commit ${result.headSha} as ${result.url}`)
  } catch {
    await worker.report("PUBLISH", "PUBLISH", { tokens: access.tokens, stop: "publish_failed" }).catch(() => undefined)
    throw new Error("Pilot publish failed")
  }
}

const [, , role, path] = process.argv
const temp = mkdtempSync(join(tmpdir(), "dcf-pilot-"))
try {
  if (!path) throw new Error("Usage: pilot-job.ts build|verify|publish <bundle-directory>")
  const args = [required("PILOT_RUN_ID"), resolve(path), temp] as const
  if (role === "build") await build(...args)
  else if (role === "verify") await verify(...args)
  else if (role === "publish") await publish(...args)
  else throw new Error("Unknown pilot job role")
} catch (error) {
  // Provider and Git errors may contain task bytes or other private details.
  console.error(error instanceof Error && error.message.startsWith("Pilot build stopped:")
    ? error.message : "Pilot job failed; the Worker will reconcile the last acknowledged stage")
  process.exitCode = 1
} finally {
  rmSync(temp, { recursive: true, force: true })
}
