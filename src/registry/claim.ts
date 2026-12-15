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
    const pin = checkClaimPin(situation.registered.repo, situation.board, situation.owner)
    if (!pin.ok) return { move: "escalate", fault: pin.refusal }
    if (situation.files.status === "unavailable") {
      return { move: "escalate", fault: { code: "files_unavailable", files: situation.files.files } }
    }
    return { move: "dispatch", setInProgress: true }
  }
  if (situation.row.status !== "dispatched") throw new Error("impossible row status")
  if (situation.row.jobBound) return { move: "ignore" }
  if (situation.registered === null) return { move: "release", deleteRow: true }
  if (situation.unadvanceable) return { move: "release", deleteRow: true }
  return { move: "dispatch", setInProgress: false }
}
