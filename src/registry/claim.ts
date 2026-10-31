import { checkClaimPin } from "./project.ts"
import type { ClaimMove, ClaimSituation, HandoffFault, HandoffView } from "./types.ts"

const missingCategory = {
  PRD: "missing-prd",
  Architecture: "missing-architecture",
  "Done when": "missing-done-when",
  "Allowed paths": "missing-allowed-paths",
} as const

const duplicateCategory = {
  PRD: "duplicate-prd",
  Architecture: "duplicate-architecture",
  "Done when": "duplicate-done-when",
  "Allowed paths": "duplicate-allowed-paths",
} as const

type SectionTitle = keyof typeof missingCategory

function isSectionTitle(section: string): section is SectionTitle {
  return Object.hasOwn(missingCategory, section)
}

function returnLeft(used: number): boolean {
  return Number.isInteger(used) && used >= 0 && used < 3
}

function handoffFault(handoff: Exclude<HandoffView, { status: "ok" }>): HandoffFault {
  switch (handoff.status) {
    case "unavailable":
      return { code: "handoff_unavailable" }
    case "missing_section":
      return {
        code: "missing_section",
        sections: handoff.sections,
        categories: handoff.sections.map((section) => {
          if (!isSectionTitle(section)) throw new Error("unknown section")
          return missingCategory[section]
        }),
      }
    case "duplicate_section": {
      if (!isSectionTitle(handoff.section)) throw new Error("unknown section")
      return { code: "duplicate_section", section: handoff.section, category: duplicateCategory[handoff.section] }
    }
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
      if (returnLeft(situation.architectureReturnsUsed)) return { move: "return_to_architecture", fault }
      return { move: "escalate", fault }
    }
    return { move: "dispatch", setInProgress: true }
  }
  if (situation.row.status !== "dispatched") throw new Error("impossible row status")
  if (situation.row.jobBound) return { move: "ignore" }
  if (situation.registered === null) return { move: "release", deleteRow: true }
  if (situation.unadvanceable) return { move: "release", deleteRow: true }
  return { move: "dispatch", setInProgress: false }
}
