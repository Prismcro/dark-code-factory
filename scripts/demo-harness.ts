/**
 * Actions entry for the issue-driven demo harness.
 * FACTORY_TOKEN (GITHUB_TOKEN): Issue comments on the factory repo.
 * TARGET_TOKEN: clone/push/PR create on dcf-demo-target.
 * DCF_DEMO_REVIEW_TOKEN: formal PR reviews (must not be the PR author identity).
 */
import { execFileSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { runWriterOnce } from "../src/demo/runWriter.ts"
import { complete, resolveDemoModel } from "../src/demo/provider.ts"
import { buildReviewerMessages, parseReviewDecision } from "../src/demo/reviewer.ts"
import { buildReworkMessages } from "../src/demo/rework.ts"
import { runReviewReworkLoop } from "../src/demo/reviewLoop.ts"
import { extractDiffs } from "../src/demo/writer.ts"
import { applyUnifiedDiff } from "../src/demo/applyDiff.ts"
import { parseIssueBody } from "../src/demo/parseIssue.ts"
import { branchName, newRunId } from "../src/demo/runId.ts"
import { pickTestCommand } from "../src/demo/cmdAllowlist.ts"
import {
  assertLiveVertexReady,
  factoryRepoGuard,
  resolveHarnessLiveMode,
} from "../src/demo/liveIntent.ts"
import { checkVertexEnv } from "../src/vertex/env.ts"
import {
  runTargetTestsInSandbox,
  runTargetTestsOnHost,
} from "../src/demo/targetSandbox.ts"

function gh(args: string[], token: string, cwd?: string): string {
  return execFileSync("gh", args, {
    encoding: "utf8",
    cwd,
    env: { ...process.env, GH_TOKEN: token, GITHUB_TOKEN: token },
  }).trim()
}

function factoryToken(): string {
  return process.env.FACTORY_TOKEN || process.env.GITHUB_TOKEN || ""
}

function targetToken(): string {
  return process.env.TARGET_TOKEN || process.env.DCF_DEMO_TARGET_TOKEN || ""
}

function reviewToken(): string {
  // Only an explicit second identity — never fall back to TARGET (self-approve fails G6).
  return process.env.DCF_DEMO_REVIEW_TOKEN || ""
}

function commentFactoryIssue(issue: string, body: string) {
  const factory = process.env.GITHUB_REPOSITORY
  if (!factory) throw new Error("GITHUB_REPOSITORY required")
  const tok = factoryToken()
  if (!tok) throw new Error("FACTORY_TOKEN/GITHUB_TOKEN required for Issue comments")
  gh(["issue", "comment", issue, "--repo", factory, "--body", body], tok)
}

function matchesIssueMarker(body: string, issueNumber: number): boolean {
  return new RegExp(`(?:^|\\n)dcf-issue:\\s*${issueNumber}\\s*(?:\\n|$)`).test(body)
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function prAuthorLogin(prUrl: string, targetRepo: string, tok: string): string {
  return gh(
    ["pr", "view", prUrl, "--repo", targetRepo, "--json", "author", "--jq", ".author.login"],
    tok,
  )
}

const FORMAL_APPROVE_MARKER = "DCF_FORMAL_REVIEW: APPROVE"

function hasForeignApprove(
  prUrl: string,
  targetRepo: string,
  authorLogin: string,
  tok: string,
): boolean {
  const raw = gh(
    ["pr", "view", prUrl, "--repo", targetRepo, "--json", "reviews,comments"],
    tok,
  )
  const data = JSON.parse(raw) as {
    reviews: Array<{ state: string; author?: { login?: string } }>
    comments: Array<{ body?: string; author?: { login?: string } }>
  }
  if (
    (data.reviews ?? []).some(
      (r) => r.state === "APPROVED" && r.author?.login && r.author.login !== authorLogin,
    )
  ) {
    return true
  }
  // Org policy may forbid Actions APPROVE; target auto-review then posts this marker comment.
  return (data.comments ?? []).some(
    (c) =>
      c.author?.login &&
      c.author.login !== authorLogin &&
      typeof c.body === "string" &&
      c.body.includes(FORMAL_APPROVE_MARKER),
  )
}

/** Wait for foreign APPROVE review or DCF_FORMAL_REVIEW marker comment. */
async function waitForForeignApprove(opts: {
  prUrl: string
  targetRepo: string
  authorLogin: string
  tok: string
  timeoutMs: number
  pollMs: number
}): Promise<boolean> {
  const deadline = Date.now() + opts.timeoutMs
  while (Date.now() < deadline) {
    if (hasForeignApprove(opts.prUrl, opts.targetRepo, opts.authorLogin, opts.tok)) {
      return true
    }
    await sleep(opts.pollMs)
  }
  return hasForeignApprove(opts.prUrl, opts.targetRepo, opts.authorLogin, opts.tok)
}

async function main() {
  const issueNumber = Number(process.env.ISSUE_NUMBER)
  const issueBody = process.env.ISSUE_BODY ?? ""
  const targetRepo = process.env.DCF_DEMO_TARGET_REPO
  const factory = process.env.GITHUB_REPOSITORY
  if (!issueNumber || !targetRepo || !factory) {
    throw new Error("ISSUE_NUMBER, DCF_DEMO_TARGET_REPO, GITHUB_REPOSITORY required")
  }
  try {
    factoryRepoGuard(factory, targetRepo)
  } catch (e) {
    commentFactoryIssue(
      String(issueNumber),
      e instanceof Error ? e.message : String(e),
    )
    process.exit(1)
  }

  const liveMode = resolveHarnessLiveMode()
  const liveEnvironment = liveMode === "live-prod" ? "prod" : "dev"
  const runHarnessTests = (worktree: string, cmds: string[]) => {
    const command = pickTestCommand(cmds)
    if (liveMode !== "offline") return runTargetTestsInSandbox(worktree, command)
    return runTargetTestsOnHost(worktree, command)
  }
  if (liveMode !== "offline") {
    try {
      const invalid = checkVertexEnv("live", liveEnvironment, process.env)
      assertLiveVertexReady(liveMode, invalid, liveEnvironment)
    } catch (e) {
      commentFactoryIssue(
        String(issueNumber),
        e instanceof Error ? e.message : String(e),
      )
      process.exit(1)
    }
  }

  const parsed = parseIssueBody(issueBody)
  if (!parsed.ok) {
    commentFactoryIssue(String(issueNumber), `Demo harness: cannot start — ${parsed.reason}`)
    process.exit(1)
  }

  const tTok = targetToken()
  if (!tTok) {
    commentFactoryIssue(
      String(issueNumber),
      "Demo harness: missing DCF_DEMO_TARGET_TOKEN (write access to demo target).",
    )
    process.exit(1)
  }

  const runId = newRunId()
  const branch = branchName(issueNumber, runId)
  const writerModel = resolveDemoModel("writer")
  const reviewerModel = resolveDemoModel("reviewer")
  const actionsUrl =
    process.env.GITHUB_SERVER_URL && process.env.GITHUB_REPOSITORY && process.env.GITHUB_RUN_ID
      ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}`
      : "(actions url unavailable)"

  commentFactoryIssue(
    String(issueNumber),
    `Demo harness started.\n\nrun_id: \`${runId}\`\nbranch: \`${branch}\`\ntarget: \`${targetRepo}\`\n` +
      `provider: \`${process.env.DCF_DEMO_PROVIDER ?? "stub"}\`\n` +
      `writer_model: \`${writerModel}\`\nreviewer_model: \`${reviewerModel}\`\nActions: ${actionsUrl}`,
  )

  const work = fs.mkdtempSync(path.join(os.tmpdir(), "dcf-target-"))
  try {
    execFileSync(
      "git",
      ["clone", `https://x-access-token:${tTok}@github.com/${targetRepo}.git`, work],
      { stdio: "pipe" },
    )
  } catch (e) {
    commentFactoryIssue(
      String(issueNumber),
      `Demo harness: could not clone target \`${targetRepo}\` (create it and install the token).\n${e instanceof Error ? e.message : String(e)}\nActions: ${actionsUrl}`,
    )
    process.exit(1)
  }
  execFileSync("git", ["checkout", "-b", branch], { cwd: work })

  const written = await runWriterOnce({
    issueBody,
    worktree: work,
    maxRounds: 3,
    model: writerModel,
    runTests: runHarnessTests,
  })
  if (!written.ok) {
    commentFactoryIssue(
      String(issueNumber),
      `Demo harness writer failed: ${written.reason}\nActions: ${actionsUrl}`,
    )
    process.exit(1)
  }

  execFileSync("git", ["add", "-A"], { cwd: work })
  execFileSync(
    "git",
    [
      "-c",
      "user.email=dcf-demo@users.noreply.github.com",
      "-c",
      "user.name=dcf-demo",
      "commit",
      "-m",
      `dcf demo ${runId} for factory issue #${issueNumber}`,
    ],
    { cwd: work },
  )
  execFileSync("git", ["push", "-u", "origin", branch], {
    cwd: work,
    env: { ...process.env, GIT_ASKPASS: "echo", GIT_TERMINAL_PROMPT: "0" },
  })

  try {
    const list = gh(
      ["pr", "list", "--repo", targetRepo, "--state", "open", "--json", "number,body"],
      tTok,
    )
    const prs = JSON.parse(list) as { number: number; body: string }[]
    for (const pr of prs) {
      if (matchesIssueMarker(pr.body ?? "", issueNumber)) {
        gh(
          [
            "pr",
            "close",
            String(pr.number),
            "--repo",
            targetRepo,
            "--comment",
            `Superseded by demo run \`${runId}\`.`,
          ],
          tTok,
        )
      }
    }
  } catch (e) {
    commentFactoryIssue(
      String(issueNumber),
      `Warning: could not list/close prior PRs: ${e instanceof Error ? e.message : String(e)}`,
    )
  }

  const prUrl = gh(
    [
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
    ],
    tTok,
  )

  commentFactoryIssue(
    String(issueNumber),
    `PR opened: ${prUrl}\ntarget: \`${targetRepo}\`\nrun_id: \`${runId}\`\nActions: ${actionsUrl}`,
  )

  const rTok = reviewToken()
  const authorLogin = prAuthorLogin(prUrl, targetRepo, tTok)
  const reviewWaitMs = Number(process.env.DCF_DEMO_REVIEW_WAIT_MS || 180_000)
  const reviewPollMs = Number(process.env.DCF_DEMO_REVIEW_POLL_MS || 10_000)
  let lastTestOutput = "writer stage passed"
  let reworkRound = 0
  let formalReviewOk = false

  const loop = await runReviewReworkLoop({
    maxReworkRounds: 2,
    review: async () => {
      const diff = execFileSync("git", ["diff", `origin/HEAD...HEAD`], {
        cwd: work,
        encoding: "utf8",
      })
      const { system, messages } = buildReviewerMessages({
        issueBody,
        diff,
        testOutput: lastTestOutput,
      })
      const { text } = await complete({ system, messages, model: reviewerModel })
      const decision = parseReviewDecision(text)
      const event = decision.event === "APPROVE" ? "APPROVE" : "REQUEST_CHANGES"
      if (rTok) {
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
            rTok,
          )
          formalReviewOk = true
        } catch (e) {
          formalReviewOk = false
          commentFactoryIssue(
            String(issueNumber),
            `Formal PR review could not be submitted (${e instanceof Error ? e.message : String(e)}). ` +
              `Use a DCF_DEMO_REVIEW_TOKEN that is not the PR author, or rely on target auto-review. Decision was ${event}.`,
          )
        }
      }
      if (!formalReviewOk && event === "APPROVE") {
        commentFactoryIssue(
          String(issueNumber),
          `Waiting up to ${Math.round(reviewWaitMs / 1000)}s for a foreign APPROVE on ${prUrl} ` +
            `(PR author \`${authorLogin}\`; target auto-review workflow or DCF_DEMO_REVIEW_TOKEN).`,
        )
        formalReviewOk = await waitForForeignApprove({
          prUrl,
          targetRepo,
          authorLogin,
          tok: tTok,
          timeoutMs: reviewWaitMs,
          pollMs: reviewPollMs,
        })
        if (!formalReviewOk) {
          commentFactoryIssue(
            String(issueNumber),
            `No foreign APPROVE appeared in time (G6). Install target auto-review or set DCF_DEMO_REVIEW_TOKEN.`,
          )
        }
      }
      commentFactoryIssue(
        String(issueNumber),
        `Review: **${event}** (run \`${runId}\`)\n\n${decision.body.slice(0, 4000)}\nActions: ${actionsUrl}`,
      )
      try {
        gh(
          ["pr", "comment", prUrl, "--repo", targetRepo, "--body", `Harness review: **${event}**\n\n${decision.body.slice(0, 4000)}`],
          tTok,
        )
      } catch {
        /* optional */
      }
      return decision
    },
    rework: async (reviewBody) => {
      reworkRound++
      const diff = execFileSync("git", ["diff", `origin/HEAD...HEAD`], {
        cwd: work,
        encoding: "utf8",
      })
      const { system, messages } = buildReworkMessages({
        issueBody,
        diff,
        reviewBody,
      })
      const { text } = await complete({ system, messages, model: writerModel })
      const diffs = extractDiffs(text)
      if (!diffs.length) return { ok: false, reason: "rework: no diff" }
      for (const d of diffs) {
        const applied = applyUnifiedDiff(work, d, parsed.allowedPaths)
        if (!applied.ok) return applied
      }
      const testResult = runHarnessTests(work, parsed.cmds)
      if (!testResult.ok) {
        const err = { stdout: testResult.output, stderr: "" } as { stdout?: string; stderr?: string }
        lastTestOutput = `${err.stdout ?? ""}${err.stderr ?? ""}`
        return { ok: false, reason: "rework tests failed" }
      }
      execFileSync("git", ["add", "-A"], { cwd: work })
      execFileSync(
        "git",
        [
          "-c",
          "user.email=dcf-demo@users.noreply.github.com",
          "-c",
          "user.name=dcf-demo",
          "commit",
          "-m",
          `dcf rework ${reworkRound} ${runId}`,
        ],
        { cwd: work },
      )
      execFileSync("git", ["push"], { cwd: work })
      const note = `Rework round ${reworkRound} pushed on \`${branch}\` (run \`${runId}\`).\nPR: ${prUrl}\nActions: ${actionsUrl}`
      commentFactoryIssue(String(issueNumber), note)
      try {
        gh(["pr", "comment", prUrl, "--repo", targetRepo, "--body", note], tTok)
      } catch {
        /* optional */
      }
      return { ok: true }
    },
  })

  if (!formalReviewOk) {
    commentFactoryIssue(
      String(issueNumber),
      `Demo harness stopped: no formal PR review was recorded (G6). PR: ${prUrl}\nActions: ${actionsUrl}`,
    )
    process.exit(1)
  }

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
  commentFactoryIssue(
    String(issueNumber),
    `Demo harness failed during review/rework.\nPR: ${prUrl}\nActions: ${actionsUrl}`,
  )
  process.exit(1)
}

main().catch((e) => {
  console.error(e)
  try {
    if (process.env.ISSUE_NUMBER && process.env.GITHUB_REPOSITORY) {
      commentFactoryIssue(
        String(process.env.ISSUE_NUMBER),
        `Demo harness crashed: ${e instanceof Error ? e.message : String(e)}`,
      )
    }
  } catch {
    /* ignore */
  }
  process.exit(1)
})
