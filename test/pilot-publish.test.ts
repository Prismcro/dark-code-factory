import assert from "node:assert/strict"
import test from "node:test"
import { publishCandidate } from "../src/pilot/publish.ts"

const candidate = { baseSha: "a".repeat(40), headSha: "b".repeat(40), digest: "c".repeat(64) }
const architecture = "## Allowed paths\n- src/**\n## Done when\n- HTTP /health"
const input = { actual: candidate, verified: candidate, architecture, checks: [], branch: "dcf/21/run", base: "main" }
const matching = { headSha: candidate.headSha, branch: input.branch, base: input.base, url: "https://github.com/owner/pilot/pull/42", number: 42, state: "open" }

test("publish_runs_no_candidate_code and reuses an existing exact PR", async () => {
  const trace: string[] = []
  for (const existing of [null, matching]) {
    const outcome = await publishCandidate(input, {
      async paths() { trace.push("paths"); return true },
      async inspectBranch() { trace.push("branch"); return existing?.headSha ?? null },
      async push() { trace.push("push") },
      async findPullRequest() { trace.push("existing"); return existing },
      async openPullRequest() { trace.push("open"); return matching },
    })
    assert.deepEqual(outcome, matching)
  }
  assert.deepEqual(trace, ["paths", "branch", "push", "existing", "open", "paths", "branch", "existing"])
})

test("conflicting_branch_or_pr_is_not_a_success", async () => {
  for (const remote of ["wrong", candidate.headSha]) {
    await assert.rejects(publishCandidate(input, {
      async paths() { return true },
      async inspectBranch() { return remote },
      async push() { assert.fail("overwrote a conflicting branch") },
      async findPullRequest() { return { ...matching, headSha: "wrong" } },
      async openPullRequest() { assert.fail("ignored a conflicting PR") },
    }), /conflict/)
  }
})
