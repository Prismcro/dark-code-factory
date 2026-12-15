/**
 * Actions entry for the issue-driven demo harness.
 * Env: ISSUE_NUMBER, ISSUE_BODY, ISSUE_URL, DCF_DEMO_TARGET_REPO, GITHUB_TOKEN (or GH_TOKEN),
 * DCF_DEMO_PROVIDER, DCF_DEMO_MODEL, TARGET_TOKEN (optional; falls back to GITHUB_TOKEN).
 */
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { runWriterOnce } from "../src/demo/runWriter.ts"
import { complete } from "../src/demo/provider.ts"
import { buildReviewerMessages, parseReviewDecision } from "../src/demo/reviewer.ts"
import { buildReworkMessages } from "../src/demo/rework.ts"
import { runReviewReworkLoop } from "../src/demo/reviewLoop.ts"
import { extractDiffs } from "../src/demo/writer.ts"
import { applyUnifiedDiff } from "../src/demo/applyDiff.ts"
import { parseIssueBody } from "../src/demo/parseIssue.ts"
import { branchName, newRunId } from "../src/demo/runId.ts"

function gh(
  args: string[],
  opts: { token?: string; cwd?: string } = {},
): string {
  const token = opts.token ?? process.env.TARGET_TOKEN ?? process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN
  return execFileSync("gh", args, {
    encoding: "utf8",
    cwd: opts.cwd,
    env: { ...process.env, GH_TOKEN: token, GITHUB_TOKEN: token },
  }).trim()
}

function commentFactoryIssue(issue: string, body: string) {
  const factory = process.env.GITHUB_REPOSITORY
  if (!factory) throw new Error("GITHUB_REPOSITORY required")
  gh(["issue", "comment", issue, "--repo", factory, "--body", body])
}

async function main() {
  const issueNumber = Number(process.env.ISSUE_NUMBER)
  const issueBody = process.env.ISSUE_BODY ?? ""
  const targetRepo = process.env.DCF_DEMO_TARGET_REPO
  const factory = process.env.GITHUB_REPOSITORY
  if (!issueNumber || !targetRepo || !factory) {
    throw new Error("ISSUE_NUMBER, DCF_DEMO_TARGET_REPO, GITHUB_REPOSITORY required")
  }

  const parsed = parseIssueBody(issueBody)
  if (!parsed.ok) {
    commentFactoryIssue(String(issueNumber), `Demo harness: cannot start — ${parsed.reason}`)
    process.exit(1)
  }

  const runId = newRunId()
  const branch = branchName(issueNumber, runId)
  const actionsUrl = process.env.GITHUB_SERVER_URL && process.env.GITHUB_REPOSITORY && process.env.GITHUB_RUN_ID
    ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
    : "(actions url unavailable)"

  commentFactoryIssue(
    String(issueNumber),
    `Demo harness started.\n\nrun_id: \`${runId}\`\nbranch: \`${branch}\`\ntarget: \`${targetRepo}\`\nActions: ${actionsUrl}`,
  )

  const work = fs.mkdtempSync(path.join(os.tmpdir(), "dcf-target-"))
  const token = process.env.TARGET_TOKEN ?? process.env.GH_TOKEN ?? process.env.GITHUB_TOKEN
  execFileSync(
    "git",
    ["clone", `https://x-access-token:${token}@github.com/${targetRepo}.git`, work],
    { stdio: "pipe" },
  )
  execFileSync("git", ["checkout", "-b", branch], { cwd: work })

  const written = await runWriterOnce({
    issueBody,
    worktree: work,
    maxRounds: 3,
  })
  if (!written.ok) {
    commentFactoryIssue(String(issueNumber), `Demo harness writer failed: ${written.reason}\nActions: ${actionsUrl}`)
    process.exit(1)
  }

  execFileSync("git", ["add", "-A"], { cwd: work })
  execFileSync("git", ["-c", "user.email=dcf-demo@users.noreply.github.com", "-c", "user.name=dcf-demo", "commit", "-m", `dcf demo ${runId} for factory issue #${issueNumber}`], {
    cwd: work,
  })
  execFileSync("git", ["push", "-u", "origin", branch], { cwd: work })

  // Close prior open PRs tagged for this issue
  try {
    const list = gh([
      "pr",
      "list",
      "--repo",
      targetRepo,
      "--state",
      "open",
      "--json",
      "number,body",
    ])
    const prs = JSON.parse(list) as { number: number; body: string }[]
    for (const pr of prs) {
      if (pr.body?.includes(`dcf-issue: ${issueNumber}`)) {
        gh([
          "pr",
          "close",
          String(pr.number),
          "--repo",
          targetRepo,
          "--comment",
          `Superseded by demo run \`${runId}\`.`,
        ])
      }
    }
  } catch {
    /* ignore list failures */
  }

  const prUrl = gh([
    "pr",
    "create",
    "--repo",
    targetRepo,
    "--head",
    branch,
    "--title",
    `dcf demo: factory #${issueNumber}`,
    "--body",
    [
      `Automated demo harness PR.`,
      ``,
      `Factory issue: ${process.env.ISSUE_URL ?? `#${issueNumber}`}`,
      `run_id: ${runId}`,
      `dcf-issue: ${issueNumber}`,
      `Actions: ${actionsUrl}`,
    ].join("\n"),
  ])

  commentFactoryIssue(String(issueNumber), `PR opened: ${prUrl}\nrun_id: \`${runId}\``)

  const model = process.env.DCF_DEMO_MODEL ?? "stub"

  const loop = await runReviewReworkLoop({
    maxReworkRounds: 2,
    review: async () => {
      const diff = execFileSync("git", ["diff", "origin/HEAD...HEAD"], {
        cwd: work,
        encoding: "utf8",
      })
      const { system, messages } = buildReviewerMessages({
        issueBody,
        diff,
        testOutput: "see writer stage",
      })
      const { text } = await complete({ system, messages, model })
      const decision = parseReviewDecision(text)
      const event = decision.event === "APPROVE" ? "APPROVE" : "REQUEST_CHANGES"
      try {
        gh(
          [
            "pr",
            "review",
            prUrl,
            "--repo",
            targetRepo,
            event === "APPROVE" ? "--approve" : "--request-changes",
            "--body",
            decision.body.slice(0, 60000),
          ],
          { token },
        )
      } catch (e) {
        commentFactoryIssue(
          String(issueNumber),
          `Review API note: ${e instanceof Error ? e.message : String(e)}\nDecision was ${event}.`,
        )
      }
      commentFactoryIssue(
        String(issueNumber),
        `Review: **${event}** (run \`${runId}\`)\n\n${decision.body.slice(0, 4000)}`,
      )
      return decision
    },
    rework: async (reviewBody) => {
      const diff = execFileSync("git", ["diff", "origin/HEAD...HEAD"], {
        cwd: work,
        encoding: "utf8",
      })
      const { system, messages } = buildReworkMessages({
        issueBody,
        diff,
        reviewBody,
      })
      const { text } = await complete({ system, messages, model })
      const diffs = extractDiffs(text)
      if (!diffs.length) return { ok: false, reason: "rework: no diff" }
      for (const d of diffs) {
        const applied = applyUnifiedDiff(work, d, parsed.allowedPaths)
        if (!applied.ok) return applied
      }
      const testCmd = parsed.cmds[0] ?? "npm test"
      try {
        execFileSync("bash", ["-lc", testCmd], { cwd: work, stdio: "pipe" })
      } catch {
        return { ok: false, reason: "rework tests failed" }
      }
      execFileSync("git", ["add", "-A"], { cwd: work })
      execFileSync(
        "git",
        ["-c", "user.email=dcf-demo@users.noreply.github.com", "-c", "user.name=dcf-demo", "commit", "-m", `dcf rework ${runId}`],
        { cwd: work },
      )
      execFileSync("git", ["push"], { cwd: work })
      commentFactoryIssue(String(issueNumber), `Rework pushed on \`${branch}\` (run \`${runId}\`).\nPR: ${prUrl}`)
      return { ok: true }
    },
  })

  if (loop.status === "approved") {
    commentFactoryIssue(
      String(issueNumber),
      `Demo harness ready for your merge.\nPR: ${prUrl}\nrun_id: \`${runId}\`\nActions: ${actionsUrl}`,
    )
    return
  }
  if (loop.status === "changes_exhausted") {
    commentFactoryIssue(
      String(issueNumber),
      `Rework budget exhausted; please take over.\nPR: ${prUrl}\nrun_id: \`${runId}\`\nActions: ${actionsUrl}`,
    )
    return
  }
  commentFactoryIssue(String(issueNumber), `Demo harness failed during review/rework.\nPR: ${prUrl}`)
  process.exit(1)
}

main().catch((e) => {
  console.error(e)
  process.exit(1)
})
