import assert from "node:assert/strict"
import { test } from "node:test"
import { aggregateSplit, compareToBaseline, type Baseline, type TaskResult } from "../src/harness-pack/score.ts"

const holdoutFour: TaskResult[] = [
  { taskId: "a", split: "holdout", resolved: true, regression: false },
  { taskId: "b", split: "holdout", resolved: true, regression: false },
  { taskId: "c", split: "holdout", resolved: true, regression: true },
  { taskId: "d", split: "holdout", resolved: false, regression: false },
]

test("aggregateSplit computes resolve and zero-regression rates", () => {
  assert.deepEqual(aggregateSplit(holdoutFour, "holdout"), {
    resolve_rate: 0.75,
    zero_regression_rate: 0.75,
  })
})

test("compareToBaseline fails holdout resolve drop beyond delta", () => {
  const baseline: Baseline = {
    deltas: { resolve: 0.05, regression: 0.05 },
    train: { resolve_rate: 1, zero_regression_rate: 1 },
    holdout: { resolve_rate: 1, zero_regression_rate: 1 },
  }
  const current = {
    train: { resolve_rate: 1, zero_regression_rate: 1 },
    holdout: { resolve_rate: 0.9, zero_regression_rate: 1 },
  }
  const result = compareToBaseline(current, baseline)
  assert.equal(result.ok, false)
  if (result.ok) return
  assert.ok(result.reasons.some((r) => r.includes("resolve_rate")))
})

test("compareToBaseline ignores train-only drops", () => {
  const baseline: Baseline = {
    deltas: { resolve: 0.05, regression: 0.05 },
    train: { resolve_rate: 1, zero_regression_rate: 1 },
    holdout: { resolve_rate: 1, zero_regression_rate: 1 },
  }
  assert.deepEqual(
    compareToBaseline(
      {
        train: { resolve_rate: 0.5, zero_regression_rate: 0.5 },
        holdout: { resolve_rate: 1, zero_regression_rate: 1 },
      },
      baseline,
    ),
    { ok: true },
  )
})

test("compareToBaseline fails holdout zero_regression_rate drop beyond delta", () => {
  const baseline: Baseline = {
    deltas: { resolve: 0.05, regression: 0.05 },
    train: { resolve_rate: 1, zero_regression_rate: 1 },
    holdout: { resolve_rate: 1, zero_regression_rate: 1 },
  }
  const result = compareToBaseline(
    {
      train: { resolve_rate: 1, zero_regression_rate: 1 },
      holdout: { resolve_rate: 1, zero_regression_rate: 0.9 },
    },
    baseline,
  )
  assert.equal(result.ok, false)
  if (result.ok) return
  assert.ok(result.reasons.some((r) => r.includes("zero_regression_rate")))
})

test("compareToBaseline fails when scored holdout set is empty", () => {
  const baseline: Baseline = {
    deltas: { resolve: 0.05, regression: 0.05 },
    train: { resolve_rate: 1, zero_regression_rate: 1 },
    holdout: { resolve_rate: 1, zero_regression_rate: 1 },
  }
  const result = compareToBaseline(
    {
      train: aggregateSplit([], "train"),
      holdout: aggregateSplit([], "holdout"),
    },
    baseline,
    { holdoutScoredCount: 0 },
  )
  assert.equal(result.ok, false)
})

test("compareToBaseline uses 0.05 when deltas missing", () => {
  const baseline = {
    train: { resolve_rate: 1, zero_regression_rate: 1 },
    holdout: { resolve_rate: 1, zero_regression_rate: 1 },
  } as Baseline
  const result = compareToBaseline(
    {
      train: { resolve_rate: 1, zero_regression_rate: 1 },
      holdout: { resolve_rate: 0.9, zero_regression_rate: 1 },
    },
    baseline,
  )
  assert.equal(result.ok, false)
})
