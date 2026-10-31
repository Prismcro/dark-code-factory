import { parse } from "yaml"
import type { Board, ClaimResult, Evidence, ProjectResult, Settings } from "./types.ts"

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
  }
}

export function acceptProject(
  _path: string,
  text: string,
  evidence: Evidence,
  _settings: Settings,
): ProjectResult {
  const file = parse(text) as ProjectFile
  return {
    ok: true,
    project: {
      boardId: file.board_id,
      boardName: evidence.board?.name ?? "",
      repo: file.repo,
      mergeSwitch: file.merge_switch ?? false,
      tokenCap: file.token_cap ?? 200_000,
      run: {
        setup: file.run.setup,
        boot: file.run.boot,
        ready: {
          path: file.run.ready.path,
          timeout_seconds: file.run.ready.timeout_seconds,
        },
        env: file.run.env ?? {},
        services: file.run.services ?? [],
        checks: file.run.checks ?? [],
      },
    },
  }
}

export function checkClaimPin(_pinnedRepo: string, _board: Board | null, _owner: string): ClaimResult {
  return { ok: true }
}
