export type Board = { id: string; name: string }

export type Evidence = {
  board: Board | null
  repo: { exists: boolean; appInstalled: boolean }
}

export type Settings = { owner: string; factoryRepo: string }

export type RunBlock = {
  setup: string
  boot: string
  ready: { path: string; timeout_seconds: number }
  env: Record<string, string>
  services: string[]
  checks: string[]
}

export type AcceptedProject = {
  boardId: string
  boardName: string
  repo: string
  mergeSwitch: boolean
  tokenCap: number
  run: RunBlock
}

export type ProjectRefusal =
  | { code: "board_name_illegal"; name: string }
  | { code: "project_malformed" }
  | { code: "board_missing" }
  | { code: "board_id_mismatch"; fileBoardId: string; evidenceBoardId: string }
  | { code: "repo_missing"; repo: string }
  | { code: "app_not_installed"; repo: string }
  | { code: "pin_mismatch"; repo: string; expected: string }
  | { code: "factory_repo"; repo: string }

export type ProjectResult =
  | { ok: true; project: AcceptedProject }
  | { ok: false; refusal: ProjectRefusal }

export type ClaimResult =
  | { ok: true }
  | { ok: false; refusal: { code: "board_missing" } | { code: "pin_mismatch"; repo: string; expected: string } }

export type Plan = {
  prd: string
  architecture: string
  doneWhen: string
  allowedPaths: string
}

export type PlanResult =
  | { ok: true; plan: Plan }
  | { ok: false; refusal: { code: "duplicate_section"; section: string } | { code: "missing_section"; sections: string[] } }

export type ClaimRow =
  | { status: "none"; lock: "open" | "lost" }
  | { status: "claimed" }
  | { status: "dispatched"; jobBound: boolean }

export type HandoffView =
  | { status: "ok" }
  | { status: "unavailable" }
  | { status: "missing_section"; sections: string[] }
  | { status: "duplicate_section"; section: string }

export type HandoffFault =
  | { code: "handoff_unavailable" }
  | {
      code: "missing_section"
      sections: string[]
      categories: Array<"missing-prd" | "missing-architecture" | "missing-done-when" | "missing-allowed-paths">
    }
  | {
      code: "duplicate_section"
      section: string
      category: "duplicate-prd" | "duplicate-architecture" | "duplicate-done-when" | "duplicate-allowed-paths"
    }

export type ClaimSituation = {
  registered: { repo: string } | null
  row: ClaimRow
  column: "ready_to_build" | "other"
  board: Board | null
  owner: string
  handoff: HandoffView
  architectureReturnsUsed: number
  unadvanceable: boolean
}

export type ClaimMove =
  | { move: "ignore" }
  | { move: "claim" }
  | { move: "release"; deleteRow: boolean }
  | { move: "return_to_architecture"; fault: HandoffFault }
  | {
      move: "escalate"
      fault: { code: "board_missing" } | { code: "pin_mismatch"; repo: string; expected: string } | HandoffFault
    }
  | { move: "dispatch"; setInProgress: boolean }
