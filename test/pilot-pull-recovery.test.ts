import assert from "node:assert/strict"
import test from "node:test"
import { GitHubResponseError } from "../src/pilot/actions.ts"
import type { DispatchIntent } from "../src/pilot/intake.ts"
import { createPullRecovery } from "../src/pilot/pull-recovery.ts"

const intent: DispatchIntent = {
  runId: "run", taskId: "21", boardId: "8", repo: "owner/pilot", baseBranch: "main", baseSha: "base",
  expectedLane: "6", correlation: "dcf-run",
  snapshot: { version: 1, spec: "s", architecture: "a", originalArchitecture: "o", gzip: null, holdout: "h", ignoredHeading: false },
}
const branch = "dcf/21/run"
const correctPr = {
  number: 42, html_url: "https://github.com/owner/pilot/pull/42", state: "open",
  head: { ref: branch, sha: "verified", repo: { full_name: intent.repo } }, base: { ref: "main" },
}

test("PR recovery checks the deterministic ref and detects PRs based on other branches", async () => {
  let sha: string | null = null
  let prs: unknown[] = []
  const recovery = createPullRecovery({
    async request(_repo, path) {
      if (path.includes("/git/ref/")) {
        if (!sha) throw new GitHubResponseError(404)
        return Response.json({ ref: `refs/heads/${branch}`, object: { sha } })
      }
      assert.equal(new URL(`https://api.github.com${path}`).searchParams.has("base"), false)
      return Response.json(prs)
    },
  })
  assert.equal(await recovery.findPublished(intent, "verified"), null)
  sha = "unrelated"
  await assert.rejects(recovery.findPublished(intent, "verified"), /conflicting ref/)
  sha = "verified"
  prs = [{ ...correctPr, base: { ref: "other" } }]
  await assert.rejects(recovery.findPublished(intent, "verified"), /conflicting outcome/)
  prs = [correctPr]
  assert.deepEqual(await recovery.findPublished(intent, "verified"), { number: 42, url: correctPr.html_url, headSha: "verified" })
})
