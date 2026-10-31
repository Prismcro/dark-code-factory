import { checkClaimPin } from "./project.ts"
import type { ClaimMove, ClaimSituation, HandoffFault, HandoffView } from "./types.ts"

function handoffFault(handoff: Exclude<HandoffView, { status: "ok" }>): HandoffFault {
  switch (handoff.status) {
    case "unavailable":
      return { code: "handoff_unavailable" }
    case "missing_section":
      return { code: "missing_section", sections: handoff.sections }
    case "duplicate_section":
      return { code: "duplicate_section", section: handoff.section }
    default: {
      const unreachable: never = handoff.status
      return unreachable
    }
  }
}

export function decideClaim(situation: ClaimSituation): ClaimMove {
  if (situation.row.status === "none") {
    if (situation.registered === null) return { move: "ignore" }
    if (situation.row.lock === "lost") return { move: "release", deleteRow: false }
    if (situation.column !== "ready_to_build") return { move: "ignore" }
    return { move: "claim" }
  }
  if (situation.row.status === "claimed") {
    if (situation.unadvanceable) return { move: "release", deleteRow: true }
    if (situation.registered === null) return { move: "release", deleteRow: true }
    if (situation.column !== "ready_to_build") return { move: "release", deleteRow: true }
    const pin = checkClaimPin(situation.registered.repo, situation.board, situation.owner)
    if (!pin.ok) return { move: "escalate", fault: pin.refusal }
    if (situation.handoff.status !== "ok") {
      const fault = handoffFault(situation.handoff)
      if (situation.architectureReturnsUsed < 3) return { move: "return_to_architecture", fault }
      return { move: "escalate", fault }
    }
    return { move: "dispatch", setInProgress: true }
  }
  if (situation.row.jobBound) return { move: "ignore" }
  if (situation.registered === null) return { move: "release", deleteRow: true }
  if (situation.unadvanceable) return { move: "release", deleteRow: true }
  return { move: "dispatch", setInProgress: false }
}
