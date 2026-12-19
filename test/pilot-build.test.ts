import assert from "node:assert/strict"
import test from "node:test"
import { buildCandidate, parsePilotPlan } from "../src/pilot/build.ts"
import { pathsRejected } from "../src/pilot/path-gate.ts"

const candidate = { baseSha: "a".repeat(40), headSha: "b".repeat(40), digest: "c".repeat(64) }
const architecture = "## Allowed paths\n- src/**\n## Done when\n- HTTP /health"
const plan = parsePilotPlan(architecture, [])
const ok = { ok: true, output: "passed" }

test("no_boot_for_rejected_diff_or_plan_diagnosis", async () => {
  const trace: string[] = []
  const outcome = await buildCandidate({ spec: "task", architecture: "## Done when\n- HTTP /health", checks: [], cap: 200000 }, {
    async report(stage, next, detail) { trace.push(`${stage}:${next}:${detail?.category ?? ""}`) },
    async write() { assert.fail("invalid plan entered writer") },
    async gate() { assert.fail("invalid plan reached path gate") },
    async withTarget() { assert.fail("invalid plan booted") },
    async review() { assert.fail("invalid plan reached candidate review") },
    async diagnose() { return { category: "missing-allowed-paths", tokens: 2 } },
    async bundle() { assert.fail("invalid plan was bundled") },
  })
  assert.equal(outcome, "architecture_return")
  assert.deepEqual(trace, ["CODE_GEN:CODE_REVIEW:", "CODE_REVIEW:CODE_REVIEW:missing-allowed-paths"])
  assert.deepEqual(pathsRejected(["other/a", "src/a", "src/../other", "src/a\\x"], ["src/**"]), ["other/a", "src/../other", "src/a\\x"])
  assert.deepEqual(pathsRejected(["src/a"], []), ["src/a"])
})

test("review_is_fresh_and_only_review_can_return_architecture", async () => {
  assert.ok(plan.ok)
  let write = 0
  const trace: string[] = []
  const outcome = await buildCandidate({ spec: "task", architecture, checks: [], cap: 200000 }, {
    async report(stage, next) { trace.push(`${stage}:${next}`) },
    async write(input) {
      assert.deepEqual(Object.keys(input).sort(), ["architecture", "failure", "plan", "spec"])
      return { ok: true, output: "", tokens: ++write }
    },
    async gate() { return write === 1 ? { ok: false, output: "out-of-scope path" } : ok },
    async withTarget(check) {
      assert.equal(write, 2)
      return check({ async visible() { return ok }, async holdout() { return { ok: true, output: "redacted summary" } } })
    },
    async review(input) {
      assert.equal(input.results, "passed\nredacted summary")
      assert.deepEqual(Object.keys(input).sort(), ["architecture", "results", "spec"])
      return { approved: true, output: "", tokens: 1 }
    },
    async diagnose() { assert.fail("valid plan was diagnosed as invalid") },
    async bundle() { return candidate },
  })
  assert.equal(outcome, "verify")
  assert.equal(write, 2)
  assert.deepEqual(trace, ["CODE_GEN:CODE_GEN", "CODE_GEN:CODE_GEN", "CODE_GEN:CODE_GEN", "CODE_GEN:DYNAMIC_ENV",
    "DYNAMIC_ENV:TEST", "TEST:HOLDOUT", "HOLDOUT:CODE_REVIEW", "CODE_REVIEW:CODE_REVIEW", "CODE_REVIEW:VERIFY"])
})

test("budgets_and_failure_context_are_bounded", async () => {
  for (const [cap, count, reason] of [[100, 4, "execution_retries_exhausted"], [1, 1, "token_cap"]] as const) {
    let calls = 0
    let failure = ""
    const outcome = await buildCandidate({ spec: "task", architecture, checks: [], cap }, {
      async report(_stage, _next, detail) { if (detail?.stop) failure = detail.stop },
      async write(input) {
        assert.equal(input.failure, calls === 0 ? "" : "failure")
        calls++
        return { ok: false, output: "failure", tokens: 2 }
      },
      async gate() { assert.fail("failed writer reached path gate") },
      async withTarget() { assert.fail("failed writer booted") },
      async review() { assert.fail("failed writer reached review") },
      async diagnose() { assert.fail("valid plan was diagnosed as invalid") },
      async bundle() { assert.fail("failed writer was bundled") },
    })
    assert.equal(outcome, reason)
    assert.equal(failure, reason)
    assert.equal(calls, count)
  }
})
