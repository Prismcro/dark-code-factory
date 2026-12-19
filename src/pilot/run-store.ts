import type { AcceptedProject } from "../registry/types.ts"

export type RunState = "CLAIMED" | "DISPATCHED" | "CODE_GEN" | "DYNAMIC_ENV" | "TEST" |
  "HOLDOUT" | "CODE_REVIEW" | "VERIFY" | "PUBLISH" | "ESCALATED" | "ARCHITECTURE" | "CANCELLED" | "PR_OPEN"
export type ClaimLease = { id: string; fence: string }
export type RunRow = ClaimLease & {
  task_id: string; board_id: string; state: RunState; created_at: string; lease_until: string; updated_at: string
  data: Record<string, unknown>
}

export class SupabaseResponseError extends Error {
  readonly status: number
  constructor(status: number) {
    super(`Supabase request returned ${status}`)
    this.status = status
  }
}

export function createSupabase(options: { url: string; key: string; fetch?: typeof fetch }) {
  const base = new URL(options.url)
  if (base.protocol !== "https:" || base.username || base.password || base.href !== `${base.origin}/` || !options.key.trim()) {
    throw new Error("Supabase requires an HTTPS origin and service key")
  }
  const fetcher = options.fetch ?? fetch
  return async (path: string, init: RequestInit = {}) => {
    if (!path.startsWith("/") || path.startsWith("//")) throw new Error("Invalid Supabase path")
    const target = new URL(path, base)
    if (target.origin !== base.origin) throw new Error("Supabase origin mismatch")
    const headers = new Headers(init.headers)
    headers.set("Authorization", `Bearer ${options.key}`)
    headers.set("apikey", options.key)
    const response = await fetcher(target, { ...init, headers, redirect: "error" })
    if (!response.ok) throw new SupabaseResponseError(response.status)
    return response
  }
}

export function createRunStore(request: ReturnType<typeof createSupabase>) {
  async function rpc<T>(name: string, payload: object): Promise<T> {
    return (await request(`/rest/v1/rpc/${name}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    })).json() as Promise<T>
  }
  async function table<T>(name: string, filters: URLSearchParams): Promise<T[]> {
    return (await request(`/rest/v1/${name}?${filters}`)).json() as Promise<T[]>
  }
  return {
    rpc,
    async seed(project: AcceptedProject) {
      await request("/rest/v1/pilot_projects", {
        method: "POST",
        headers: { "Content-Type": "application/json", Prefer: "return=minimal" },
        body: JSON.stringify({ board_id: project.boardId, project }),
      })
    },
    async getProject(boardId: string): Promise<AcceptedProject | null> {
      const [row] = await table<{ project: AcceptedProject }>("pilot_projects", new URLSearchParams({ board_id: `eq.${boardId}` }))
      return row?.project ?? null
    },
    async getRun(runId: string): Promise<RunRow | null> {
      return (await table<RunRow>("pilot_runs", new URLSearchParams({ id: `eq.${runId}` })))[0] ?? null
    },
    async previousPull(taskId: string): Promise<{ number: number; url: string; headSha: string } | null> {
      const rows = await table<RunRow>("pilot_runs", new URLSearchParams({
        task_id: `eq.${taskId}`, state: "eq.PR_OPEN", order: "created_at.desc", limit: "1",
      }))
      const prior = rows[0]?.data
      return typeof prior?.prNumber === "number" && typeof prior.prUrl === "string" && typeof prior.headSha === "string"
        ? { number: prior.prNumber, url: prior.prUrl, headSha: prior.headSha } : null
    },
    async architectureReturns(taskId: string): Promise<number> {
      const [row] = await table<{ architecture_returns: number }>("pilot_tickets", new URLSearchParams({ task_id: `eq.${taskId}` }))
      return row?.architecture_returns ?? 0
    },
    listJobTokens(runId: string) {
      return table<{ token: string; expires_at: string }>("pilot_job_tokens", new URLSearchParams({ run_id: `eq.${runId}` }))
    },
    async clearJobTokens(runId: string) {
      await request(`/rest/v1/pilot_job_tokens?${new URLSearchParams({ run_id: `eq.${runId}` })}`, { method: "DELETE" })
    },
    async activeRun(taskId: string): Promise<RunRow | null> {
      return (await table<RunRow>("pilot_runs", new URLSearchParams({
        task_id: `eq.${taskId}`, state: "in.(CLAIMED,DISPATCHED,CODE_GEN,DYNAMIC_ENV,TEST,HOLDOUT,CODE_REVIEW,VERIFY,PUBLISH)",
      })))[0] ?? null
    },
    async staleRuns(boardId: string, now: Date, states: readonly RunState[]): Promise<RunRow[]> {
      return table("pilot_runs", new URLSearchParams({
        board_id: `eq.${boardId}`, state: `in.(${states.join(",")})`, lease_until: `lte.${now.toISOString()}`,
        limit: "100", order: "lease_until.asc,id.asc",
      }))
    },
    tryClaim(taskId: string, boardId: string) {
      return rpc<RunRow | null>("pilot_try_claim", { p_task: taskId, p_board: boardId })
    },
    takeLease(runId: string) {
      return rpc<RunRow | null>("pilot_take_lease", { p_run: runId })
    },
    advanceOwned(lease: ClaimLease, expected: RunState, state: RunState, patch: Record<string, unknown> = {}) {
      return rpc<boolean>("pilot_advance", { p_run: lease.id, p_fence: lease.fence, p_expected: expected, p_state: state, p_patch: patch })
    },
    releaseOwned(lease: ClaimLease, expected: RunState) {
      return rpc<boolean>("pilot_release", { p_run: lease.id, p_fence: lease.fence, p_expected: expected })
    },
    reserveSnapshot<T>(lease: ClaimLease, reservation: object) {
      return rpc<(T & { version: number }) | null>("pilot_reserve_snapshot", {
        p_run: lease.id, p_fence: lease.fence, p_reservation: reservation,
      })
    },
  }
}
