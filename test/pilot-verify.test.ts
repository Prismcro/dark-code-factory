import assert from "node:assert/strict"
import test from "node:test"
import { verifyCandidate } from "../src/pilot/verify.ts"

const expected = { baseSha: "a".repeat(40), headSha: "b".repeat(40), digest: "c".repeat(64) }
const architecture = "## Allowed paths\n- src/**\n## Done when\n- HTTP /health"

test("fabricated_target_output_cannot_authorize_publish", async () => {
  const calls: string[] = []
  for (const result of [false, true]) {
    const outcome = await verifyCandidate({ actual: expected, expected, architecture, checks: [], holdout: "HTTP /health" }, {
      async paths() { return true },
      async holdout(checks) {
        assert.deepEqual(checks, [{ kind: "http", path: "/health" }])
        return result
      },
      async report(passed, candidate) { calls.push(`${passed}:${candidate?.headSha ?? "none"}`) },
    })
    assert.equal(outcome, result)
  }
  assert.deepEqual(calls, ["false:none", `true:${expected.headSha}`])
})

test("bundle_or_path_mismatch_prevents_verify_boot", async () => {
  for (const [actual, paths] of [[{ ...expected, digest: "d".repeat(64) }, true], [expected, false]] as const) {
    const outcome = await verifyCandidate({ actual, expected, architecture, checks: [], holdout: "HTTP /health" }, {
      async paths() { return paths },
      async holdout() { assert.fail("unverified candidate booted") },
      async report(ok) { assert.equal(ok, false) },
    })
    assert.equal(outcome, false)
  }
})
