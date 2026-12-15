export type HoldoutStageResult = {
  passed: boolean
  summary: string
  failureNames: string[]
  errorOutput: string
}

export type PublishJobContract = {
  mayBootTarget: false
  mayRunHoldout: false
  mayRunChecks: false
  runsPathGate: true
}

export const publishJobContract: PublishJobContract = {
  mayBootTarget: false,
  mayRunHoldout: false,
  mayRunChecks: false,
  runsPathGate: true,
}

export function decideBuildHoldout(
  result: HoldoutStageResult,
):
  | { next: "code_review" }
  | {
      next: "retry_code_gen"
      spendExecutionRetry: true
      context: { failureNames: string[]; errorOutput: string }
    } {
  if (result.passed) return { next: "code_review" }
  return {
    next: "retry_code_gen",
    spendExecutionRetry: true,
    context: { failureNames: result.failureNames, errorOutput: result.errorOutput },
  }
}

export function decideVerifyHoldout(
  result: HoldoutStageResult,
): { next: "publish" } | { next: "escalate"; spendExecutionRetry: false; reason: string } {
  if (result.passed) return { next: "publish" }
  return { next: "escalate", spendExecutionRetry: false, reason: result.summary }
}
