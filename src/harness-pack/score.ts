export type TaskResult = {
  taskId: string
  split: "train" | "holdout"
  resolved: boolean
  regression: boolean
}

export type SplitMetrics = {
  resolve_rate: number
  zero_regression_rate: number
}

export type Baseline = {
  deltas?: { resolve?: number; regression?: number }
  train: SplitMetrics
  holdout: SplitMetrics
}

const DEFAULT_DELTA = 0.05

export function aggregateSplit(
  results: readonly TaskResult[],
  split: "train" | "holdout",
): SplitMetrics {
  const rows = results.filter((r) => r.split === split)
  if (rows.length === 0) return { resolve_rate: 0, zero_regression_rate: 0 }
  const resolved = rows.filter((r) => r.resolved).length
  const noRegression = rows.filter((r) => !r.regression).length
  return {
    resolve_rate: resolved / rows.length,
    zero_regression_rate: noRegression / rows.length,
  }
}

export function compareToBaseline(
  current: { train: SplitMetrics; holdout: SplitMetrics },
  baseline: Baseline,
  opts: { holdoutScoredCount?: number } = {},
): { ok: true } | { ok: false; reasons: string[] } {
  const reasons: string[] = []
  if (opts.holdoutScoredCount === 0) {
    return { ok: false, reasons: ["holdout scored task count is 0"] }
  }
  const resolveDelta = baseline.deltas?.resolve ?? DEFAULT_DELTA
  const regressionDelta = baseline.deltas?.regression ?? DEFAULT_DELTA
  const resolveDrop = baseline.holdout.resolve_rate - current.holdout.resolve_rate
  if (resolveDrop > resolveDelta + Number.EPSILON) {
    reasons.push(`holdout resolve_rate dropped by ${resolveDrop} (limit ${resolveDelta})`)
  }
  const regrDrop = baseline.holdout.zero_regression_rate - current.holdout.zero_regression_rate
  if (regrDrop > regressionDelta + Number.EPSILON) {
    reasons.push(
      `holdout zero_regression_rate dropped by ${regrDrop} (limit ${regressionDelta})`,
    )
  }
  return reasons.length === 0 ? { ok: true } : { ok: false, reasons }
}
