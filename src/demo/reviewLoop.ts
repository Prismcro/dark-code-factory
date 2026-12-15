import type { ReviewDecision } from "./reviewer.ts"

export type LoopStatus = "approved" | "changes_exhausted" | "failed"

export type LoopResult = { status: LoopStatus; rounds: number }

export async function runReviewReworkLoop(opts: {
  maxReworkRounds: number
  review: () => Promise<ReviewDecision>
  rework: (reviewBody: string) => Promise<{ ok: true } | { ok: false; reason: string }>
}): Promise<LoopResult> {
  let rounds = 0
  let reworks = 0
  for (;;) {
    const decision = await opts.review()
    rounds++
    if (decision.event === "APPROVE") {
      return { status: "approved", rounds }
    }
    if (reworks >= opts.maxReworkRounds) {
      return { status: "changes_exhausted", rounds }
    }
    const fixed = await opts.rework(decision.body)
    if (!fixed.ok) {
      return { status: "failed", rounds }
    }
    reworks++
  }
}
