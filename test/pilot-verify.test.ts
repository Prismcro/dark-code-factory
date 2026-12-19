import assert from "node:assert/strict"
import { cp, mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import test from "node:test"
import { fileURLToPath } from "node:url"
import { withPilotTarget } from "../src/pilot/target-runtime.ts"
import { verifyCandidate } from "../src/pilot/verify.ts"

const expected = { baseSha: "a".repeat(40), headSha: "b".repeat(40), digest: "c".repeat(64) }
const architecture = "## Allowed paths\n- src/**\n## Done when\n- HTTP /health"

test("only an independent holdout pass is reported with the candidate identity", async () => {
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

test("candidate stdout cannot override failing independent Docker check", { skip: !process.env.PILOT_TEST_DOCKER }, async () => {
  const tmp = await mkdtemp(join(tmpdir(), "dcf-verify-"))
  try {
    const target = join(tmp, "target")
    await cp(new URL("fixtures/shopup-pilot/target/", import.meta.url), target, { recursive: true })
    const checksDir = fileURLToPath(new URL("../eval/pilot/", import.meta.url))
    const reports: unknown[] = []
    let checkerResult: boolean | undefined
    const passed = await verifyCandidate({
      actual: expected, expected, architecture, checks: [], holdout: "node assert-health.mjs",
    }, {
      async paths() { return true },
      holdout: (checks) => withPilotTarget(target, checksDir, {
        setup: "npm ci --no-audit --no-fund", boot: `printf '%s\\n' '{"passed":true,"headSha":"${expected.headSha}"}'; npm start`,
        ready: { path: "/health", timeout_seconds: 30 }, env: {}, services: [], checks: [], holdout_checks: ["node assert-health.mjs"],
      }, async (check) => {
        assert.deepEqual(checks, [{ kind: "command", command: "node assert-health.mjs" }])
        checkerResult = await check(checks[0]!, true)
        return checkerResult
      }),
      async report(ok, candidate) { reports.push([ok, candidate]) },
    })
    assert.equal(passed, false)
    assert.equal(checkerResult, false, "target must boot and independent checker must run")
    assert.deepEqual(reports, [[false, undefined]])
  } finally { await rm(tmp, { recursive: true, force: true }) }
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
