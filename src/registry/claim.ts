import { checkClaimPin } from "./project.ts"
import type { ClaimMove, ClaimSituation } from "./types.ts"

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
    if (situation.handoff.status === "ok") {
      const pin = checkClaimPin(situation.registered.repo, situation.board, situation.owner)
      if (pin.ok) return { move: "dispatch", setInProgress: true }
    }
  }
  throw new Error("not implemented")
}
