import assert from "node:assert/strict"
import { test } from "node:test"
import { evaluateTaskExpectation } from "../src/harness-pack/expect.ts"
import { aggregateSplit, compareToBaseline } from "../src/harness-pack/score.ts"
import type { TaskResult } from "../src/harness-pack/score.ts"

test("evaluateTaskExpectation enforces fail-plausible stays unresolved", () => {
  assert.equal(evaluateTaskExpectation("pass", true), "ok")
  assert.equal(evaluateTaskExpectation("pass", false), "fail")
  assert.equal(evaluateTaskExpectation("fail-plausible", false), "ok")
  assert.equal(evaluateTaskExpectation("fail-plausible", true), "fail")
})

test("pack gate fails when holdout resolve is forced down", () => {
  const results: TaskResult[] = [
    { taskId: "h1", split: "holdout", resolved: true, regression: false },
    { taskId: "h2", split: "holdout", resolved: false, regression: false },
  ]
  const current = {
    train: { resolve_rate: 1, zero_regression_rate: 1 },
    holdout: aggregateSplit(results, "holdout"),
  }
  const gate = compareToBaseline(current, {
    deltas: { resolve: 0.05, regression: 0.05 },
    train: { resolve_rate: 1, zero_regression_rate: 1 },
    holdout: { resolve_rate: 1, zero_regression_rate: 1 },
  })
  assert.equal(gate.ok, false)
})
