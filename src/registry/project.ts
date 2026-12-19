import { parse } from "yaml"
import type { Board, ClaimResult, Evidence, ProjectRefusal, ProjectResult, RunBlock, Settings } from "./types.ts"

const fileKeys = new Set(["board_id", "repo", "merge_switch", "token_cap", "run"])
const runKeys = new Set(["setup", "boot", "ready", "env", "services", "checks", "holdout_checks"])
const readyKeys = new Set(["path", "timeout_seconds"])

type ProjectFile = {
  board_id: string
  repo: string
  merge_switch?: boolean
  token_cap?: number
  run: {
    setup: string
    boot: string
    ready: { path: string; timeout_seconds: number }
    env?: Record<string, string>
    services?: string[]
    checks?: string[]
    holdout_checks?: string[]
  }
}

export function acceptProject(
  path: string,
  text: string,
  evidence: Evidence,
  settings: Settings,
): ProjectResult {
  const named = boardName(path)
  if (!named.ok) return named
  const shaped = projectShape(text, named.name)
  if (!shaped.ok) return shaped
  const file = shaped.file
  const board = evidence.board
  if (!board) return { ok: false, refusal: { code: "board_missing" } }
  if (board.id !== file.board_id) {
    return { ok: false, refusal: { code: "board_id_mismatch", fileBoardId: file.board_id, evidenceBoardId: board.id } }
  }
  if (!evidence.repo.exists) return { ok: false, refusal: { code: "repo_missing", repo: file.repo } }
  if (!evidence.repo.appInstalled) return { ok: false, refusal: { code: "app_not_installed", repo: file.repo } }
  const expected = `${settings.owner}/${board.name}`
  if (file.repo !== expected) return { ok: false, refusal: { code: "pin_mismatch", repo: file.repo, expected } }
  if (file.repo.toLowerCase() === settings.factoryRepo.toLowerCase()) {
    return { ok: false, refusal: { code: "factory_repo", repo: file.repo } }
  }
  return {
    ok: true,
    project: {
      boardId: file.board_id,
      boardName: board.name,
      repo: file.repo,
      mergeSwitch: file.merge_switch ?? false,
      tokenCap: file.token_cap ?? 200_000,
      run: runBlock(file),
    },
  }
}

export function checkClaimPin(pinnedRepo: string, board: Board | null, owner: string): ClaimResult {
  if (!board) return { ok: false, refusal: { code: "board_missing" } }
  const expected = `${owner}/${board.name}`
  if (pinnedRepo !== expected) return { ok: false, refusal: { code: "pin_mismatch", repo: pinnedRepo, expected } }
  return { ok: true }
}

function boardName(path: string): { ok: true; name: string } | { ok: false; refusal: ProjectRefusal } {
  const prefix = "projects/"
  const suffix = ".yaml"
  if (!path.startsWith(prefix) || !path.endsWith(suffix)) {
    return { ok: false, refusal: { code: "project_malformed" } }
  }
  const name = path.slice(prefix.length, -suffix.length)
  if (name === "" || name === "." || name === ".." || name.includes("/")) {
    return { ok: false, refusal: { code: "board_name_illegal", name } }
  }
  return { ok: true, name }
}

function projectShape(
  text: string,
  stem: string,
): { ok: true; file: ProjectFile } | { ok: false; refusal: ProjectRefusal } {
  let raw: unknown
  try {
    raw = parse(text)
  } catch {
    return { ok: false, refusal: { code: "project_malformed" } }
  }
  if (!isRecord(raw) || !keysKnown(raw, fileKeys)) return malformed()
  if (typeof raw.board_id !== "string" || raw.board_id === "") return malformed()
  if (typeof raw.repo !== "string") return malformed()
  const slash = raw.repo.indexOf("/")
  if (slash <= 0 || raw.repo.includes("/", slash + 1)) return malformed()
  if (raw.repo.slice(slash + 1) !== stem) return malformed()
  if ("merge_switch" in raw && typeof raw.merge_switch !== "boolean") return malformed()
  if ("token_cap" in raw && !isPositiveInt(raw.token_cap)) return malformed()
  if (!isRecord(raw.run) || !keysKnown(raw.run, runKeys)) return malformed()
  if (!nonEmpty(raw.run.setup) || !nonEmpty(raw.run.boot)) return malformed()
  if (!isRecord(raw.run.ready) || !keysKnown(raw.run.ready, readyKeys)) return malformed()
  if (!nonEmpty(raw.run.ready.path) || !isPositiveInt(raw.run.ready.timeout_seconds)) return malformed()
  if ("env" in raw.run && !stringMap(raw.run.env)) return malformed()
  if ("services" in raw.run && !stringList(raw.run.services)) return malformed()
  if ("checks" in raw.run && !stringList(raw.run.checks)) return malformed()
  if ("holdout_checks" in raw.run && !stringList(raw.run.holdout_checks)) return malformed()
  return { ok: true, file: raw as ProjectFile }
}

function runBlock(file: ProjectFile): RunBlock {
  return {
    setup: file.run.setup,
    boot: file.run.boot,
    ready: { path: file.run.ready.path, timeout_seconds: file.run.ready.timeout_seconds },
    env: file.run.env ?? {},
    services: file.run.services ?? [],
    checks: file.run.checks ?? [],
    holdout_checks: file.run.holdout_checks ?? [],
  }
}

function malformed(): { ok: false; refusal: ProjectRefusal } {
  return { ok: false, refusal: { code: "project_malformed" } }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function keysKnown(value: Record<string, unknown>, allowed: Set<string>): boolean {
  return Object.keys(value).every((key) => allowed.has(key))
}

function nonEmpty(value: unknown): value is string {
  return typeof value === "string" && value !== ""
}

function isPositiveInt(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 1
}

function stringMap(value: unknown): value is Record<string, string> {
  if (!isRecord(value)) return false
  return Object.values(value).every((item) => typeof item === "string")
}

function stringList(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((item) => nonEmpty(item))
}
