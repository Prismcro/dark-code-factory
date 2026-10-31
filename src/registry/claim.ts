import { checkClaimPin } from "./project.ts"
import type { ClaimMove, ClaimSituation } from "./types.ts"

export function decideClaim(situation: ClaimSituation): ClaimMove {
  if (situation.row.status === "none") {
    if (situation.row.lock === "open" && situation.registered && situation.column === "ready_to_build") {
      return { move: "claim" }
    }
    throw new Error("not implemented")
  }
  if (situation.row.status === "claimed" && situation.registered && situation.handoff.status === "ok") {
    const pin = checkClaimPin(situation.registered.repo, situation.board, situation.owner)
    if (pin.ok) return { move: "dispatch", setInProgress: true }
  }
  throw new Error("not implemented")
}
