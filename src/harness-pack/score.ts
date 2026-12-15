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
  deltas: { resolve: number; regression: number }
  train: SplitMetrics
  holdout: SplitMetrics
}

export function aggregateSplit(
  results: readonly TaskResult[],
  split: "train" | "holdout",
): SplitMetrics {
  const rows = results.filter((r) => r.split === split)
  if (rows.length === 0) return { resolve_rate: 1, zero_regression_rate: 1 }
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
): { ok: true } | { ok: false; reasons: string[] } {
  const reasons: string[] = []
  const resolveDrop = baseline.holdout.resolve_rate - current.holdout.resolve_rate
  if (resolveDrop > baseline.deltas.resolve) {
    reasons.push(
      `holdout resolve_rate dropped by ${resolveDrop} (limit ${baseline.deltas.resolve})`,
    )
  }
  const regrDrop = baseline.holdout.zero_regression_rate - current.holdout.zero_regression_rate
  if (regrDrop > baseline.deltas.regression) {
    reasons.push(
      `holdout zero_regression_rate dropped by ${regrDrop} (limit ${baseline.deltas.regression})`,
    )
  }
  return reasons.length === 0 ? { ok: true } : { ok: false, reasons }
}
