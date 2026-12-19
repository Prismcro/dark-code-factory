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
  holdout_checks: string[]
}

export type AcceptedProject = {
  boardId: string
  boardName: string
  repo: string
  repoId?: number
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

export type ClaimRow =
  | { status: "none"; lock: "open" | "lost" }
  | { status: "claimed" }
  | { status: "dispatched"; jobBound: boolean }

export type TicketRole = "spec" | "architecture" | "holdout"

export type TicketFiles =
  | { status: "ok"; spec: string; architecture: string; holdout: string | null }
  | { status: "unavailable"; files: TicketRole[] }

export type TicketFault = { code: "files_unavailable"; files: TicketRole[] }

export type ClaimSituation = {
  registered: { repo: string } | null
  row: ClaimRow
  column: "ready_to_build" | "other"
  board: Board | null
  owner: string
  files: TicketFiles
  architectureReturnsUsed: number
  unadvanceable: boolean
}

export type ClaimMove =
  | { move: "ignore" }
  | { move: "claim" }
  | { move: "release"; deleteRow: boolean }
  | {
      move: "escalate"
      fault: { code: "board_missing" } | { code: "pin_mismatch"; repo: string; expected: string } | TicketFault
    }
  | { move: "dispatch"; setInProgress: boolean }
