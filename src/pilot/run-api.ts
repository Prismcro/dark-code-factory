import { trustedIdentity } from "./actions.ts"
import type { JobIdentity, JobRole } from "./actions.ts"
import type { DispatchIntent } from "./intake.ts"
import type { RunRow, RunState, createRunStore } from "./run-store.ts"
import type { PullRecord } from "./sweep.ts"

export type CandidateIdentity = { baseSha: string; headSha: string; digest: string }
type Published = { headSha: string; prUrl: string; prNumber: number }
type Token = { token: string; expires_at: string }
type Dict = Record<string, unknown>
type Settings = { repo: string; branch: string; boardId: string }
const issuer = "https://token.actions.githubusercontent.com"

function object(value: unknown): Dict {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Expected an object")
  return value as Dict
}

export function createOidcVerifier(options: { audience: string; fetch?: typeof fetch; now?: () => number }) {
  const fetcher = options.fetch ?? fetch
  const now = options.now ?? (() => Math.floor(Date.now() / 1000))
  let cached: { expires: number; keys: (JsonWebKey & { kid?: string })[] } | undefined
  return async (token: string): Promise<JobIdentity> => {
    if (token.length > 16_384 || !/^[\w-]+\.[\w-]+\.[\w-]+$/.test(token)) throw new Error("Invalid OIDC token")
    const [headerPart, claimsPart, signature] = token.split(".") as [string, string, string]
    const decode = (part: string) => object(JSON.parse(Buffer.from(part, "base64url").toString("utf8")))
    const header = decode(headerPart)
    if (header.alg !== "RS256" || typeof header.kid !== "string") throw new Error("Untrusted OIDC header")
    if (!cached || cached.expires <= now()) {
      const response = await fetcher(`${issuer}/.well-known/jwks`, { redirect: "error", signal: AbortSignal.timeout(10_000) })
      if (!response.ok) throw new Error("GitHub OIDC signing keys unavailable")
      const result = await response.json() as { keys: (JsonWebKey & { kid?: string })[] }
      cached = { expires: now() + 300, keys: result.keys }
    }
    const jwk = cached.keys.find((key) => key.kid === header.kid && key.kty === "RSA" && (!key.alg || key.alg === "RS256"))
    if (!jwk) throw new Error("Unknown OIDC signing key")
    const key = await crypto.subtle.importKey("jwk", jwk, { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"])
    if (!await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, new Uint8Array(Buffer.from(signature, "base64url")),
      new TextEncoder().encode(`${headerPart}.${claimsPart}`))) throw new Error("Invalid OIDC signature")
    const c = decode(claimsPart)
    if (c.iss !== issuer || c.aud !== options.audience || typeof c.exp !== "number" || c.exp <= now() ||
        typeof c.nbf !== "number" || c.nbf > now() + 30) throw new Error("Untrusted OIDC claims")
    const role = String(c.environment).replace(/^shopup-pilot-/, "")
    if (c.environment !== `shopup-pilot-${role}` || !["build", "verify", "publish"].includes(role)) throw new Error("Untrusted job role")
    return { repo: String(c.repository), workflowRef: String(c.workflow_ref), event: String(c.event_name),
      runId: String(c.run_id), runAttempt: String(c.run_attempt), role: role as JobRole }
  }
}

function candidate(value: unknown): CandidateIdentity | null {
  if (!value || typeof value !== "object") return null
  const c = value as Partial<CandidateIdentity>
  return typeof c.baseSha === "string" && /^[a-f0-9]{40}$/.test(c.baseSha) &&
    typeof c.headSha === "string" && /^[a-f0-9]{40}$/.test(c.headSha) &&
    typeof c.digest === "string" && /^[a-f0-9]{64}$/.test(c.digest)
    ? { baseSha: c.baseSha, headSha: c.headSha, digest: c.digest } : null
}

export function sameCandidate(expected: unknown, supplied: unknown): boolean {
  const left = candidate(expected)
  const right = candidate(supplied)
  return left !== null && right !== null && left.baseSha === right.baseSha && left.headSha === right.headSha && left.digest === right.digest
}

type Store = Pick<ReturnType<typeof createRunStore>, "getRun" | "getProject"> & {
  rpc(name: string, payload: Dict): Promise<unknown>
}
type Ports = {
  settings: Settings; store: Store
  identity(token: string): Promise<JobIdentity>
  bind(intent: DispatchIntent, identity: JobIdentity): Promise<"wait" | "deny" | "bind">
  currentLane(intent: DispatchIntent): Promise<string | null>
  mint(repo: string, permissions: { contents: "read" | "write"; pull_requests?: "write" }, repositoryId?: number): Promise<Token>
  revoke(token: string): Promise<void>
  readSnapshot(key: string): Promise<Uint8Array | null>
  previousPull?(taskId: string): Promise<PullRecord | null>
  appActorId?: string
}

const buildStages: RunState[] = ["CODE_GEN", "DYNAMIC_ENV", "TEST", "HOLDOUT", "CODE_REVIEW"]
const allowed: Record<string, readonly RunState[]> = {
  CODE_GEN: ["DYNAMIC_ENV", "CODE_REVIEW"], DYNAMIC_ENV: ["TEST", "CODE_GEN"],
  TEST: ["HOLDOUT", "CODE_GEN", "CODE_REVIEW"], HOLDOUT: ["CODE_REVIEW", "CODE_GEN"],
  CODE_REVIEW: ["VERIFY", "CODE_GEN"], VERIFY: ["PUBLISH"], PUBLISH: [],
}
const answer = (status: number, error: string) => Response.json({ error }, { status })
const roleFor = (state: RunState) => buildStages.includes(state) ? "build" : state === "VERIFY" ? "verify" : state === "PUBLISH" ? "publish" : null

export function createRunApi(ports: Ports) {
  const { store, settings } = ports
  const update = (row: RunRow, auth: JobIdentity, state: RunState, patch: Dict) => store.rpc("pilot_job_update", {
    p_run: row.id, p_actions: auth.runId, p_expected: row.state, p_seq: row.data.seq ?? 0, p_state: state, p_patch: patch,
  })

  return async function handleRunRequest(request: Request): Promise<Response> {
    const path = /^\/api\/internal\/runs\/([a-f0-9-]{36})\/(credentials|metrics|snapshots|publish-outcome)$/.exec(new URL(request.url).pathname)
    if (!path || request.method !== "POST") return answer(404, "not_found")
    const [, id, endpoint] = path
    const bearer = /^Bearer ([\w.-]+)$/.exec(request.headers.get("Authorization") ?? "")?.[1]
    if (!bearer) return answer(401, "identity_required")
    let auth: JobIdentity
    try { auth = await ports.identity(bearer) } catch { return answer(401, "invalid_identity") }
    if (!trustedIdentity(settings, auth)) return answer(403, "untrusted_workflow")
    let body: Dict
    try {
      const raw = await request.text()
      if (raw.length > 16_384) return answer(413, "request_too_large")
      body = object(JSON.parse(raw))
    } catch { return answer(400, "invalid_json") }
    try {
      let row = await store.getRun(id!)
      if (!row || row.board_id !== settings.boardId || row.board_id === "103") return answer(404, "run_not_found")
      const intent = row.data.dispatchIntent as DispatchIntent | undefined
      if (!intent || intent.runId !== row.id || intent.boardId !== row.board_id || intent.taskId !== row.task_id ||
          intent.repo.toLowerCase() === settings.repo.toLowerCase()) return answer(409, "dispatch_intent_unavailable")
      const project = await store.getProject(row.board_id)
      if (!project || project.repo !== intent.repo || project.repoId !== intent.repoId || project.mergeSwitch) return answer(409, "project_changed")
      if (endpoint === "credentials" && row.state === "DISPATCHED" && auth.role === "build") {
        const bound = await ports.bind(intent, auth)
        if (bound === "wait") return answer(409, "dispatch_in_flight")
        if (bound === "deny") return answer(403, "dispatch_not_attributed")
        row = await store.getRun(id!)
        if (!row) return answer(409, "run_not_available")
      }
      if (row.data.actionsRunId !== auth.runId) return answer(403, "wrong_run")
      const previous = row.data.lastReport as Dict | undefined
      if (endpoint === "metrics" && previous?.role === auth.role && previous?.payload === JSON.stringify(body)) {
        return Response.json({ state: row.state, replay: true })
      }
      if (row.data.stop || row.data.finishing) return answer(409, "run_stopping")
      const expectedRole = roleFor(row.state)
      if (expectedRole !== auth.role) {
        if (endpoint === "credentials" && auth.role !== "build") return answer(409, "phase_not_ready")
        return answer(403, "wrong_role_or_phase")
      }

      if (endpoint === "credentials") {
        if (await ports.currentLane(intent) !== row.data.expectedLane) return answer(409, "human_lane_changed")
        let priorPr = row.data.priorPr as PullRecord | undefined | null
        if (auth.role === "publish") {
          if (!sameCandidate(row.data.verified, body.candidate)) return answer(409, "candidate_not_verified")
          if (!row.data.publishIntent) {
            priorPr = await ports.previousPull?.(row.task_id) ?? null
            if (priorPr && !ports.appActorId) return answer(409, "prior_pr_recovery_not_configured")
            if (!await update(row, auth, "PUBLISH", { publishIntent: candidate(body.candidate), priorPr })) {
              return answer(409, "phase_changed")
            }
          }
        }
        const access = await ports.mint(project.repo, auth.role === "publish"
          ? { contents: "write", pull_requests: "write" } : { contents: "read" }, project.repoId)
        let recorded: unknown = false
        try {
          recorded = await store.rpc("pilot_job_token", { p_run: row.id, p_actions: auth.runId,
            p_state: row.state, p_token: access.token, p_expires: access.expires_at })
        } finally {
          if (!recorded) await ports.revoke(access.token)
        }
        if (!recorded) return answer(409, "phase_changed")
        return Response.json({ ...access, repo: project.repo, taskId: row.task_id, baseBranch: intent.baseBranch, baseSha: intent.baseSha,
          run: { ...project.run, holdout_checks: [] }, tokenCap: project.tokenCap, tokens: Number(row.data.tokens ?? 0),
          candidate: row.data.candidate ?? null, priorPr: priorPr ?? null }, { headers: { "Cache-Control": "no-store" } })
      }

      if (endpoint === "snapshots") {
        const role = body.role
        const refs = intent.snapshot
        const key = role === "architecture" ? refs.architecture : role === "spec" && auth.role === "build" ? refs.spec :
          role === "gzip" && auth.role === "build" ? refs.gzip :
          role === "holdout" && (auth.role === "verify" || row.state === "HOLDOUT") ? refs.holdout : undefined
        if (key === undefined) return answer(403, "snapshot_role_denied")
        if (key === null) return new Response(null, { status: 204 })
        const bytes = await ports.readSnapshot(key)
        return bytes ? new Response(new Uint8Array(bytes), { headers: { "Cache-Control": "no-store" } }) : answer(409, "snapshot_missing")
      }

      if (endpoint === "publish-outcome") {
        const valid = candidate(row.data.verified)
        const number = Number(body.prNumber)
        const url = `https://github.com/${intent.repo}/pull/${number}`
        if (auth.role !== "publish" || !row.data.publishIntent || !valid || body.headSha !== valid.headSha ||
            !Number.isSafeInteger(number) || number < 1 || body.prUrl !== url) return answer(409, "invalid_publish_outcome")
        const outcome: Published = { headSha: valid.headSha, prUrl: url, prNumber: number }
        const prior = row.data.outcome as Published | undefined
        if (prior) return prior.prUrl === url ? Response.json({ state: row.state, replay: true }) : answer(409, "outcome_conflict")
        return await update(row, auth, "PUBLISH", { outcome }) ? Response.json({ state: row.state }) : answer(409, "phase_changed")
      }

      const stage = row.state
      const total = body.tokens
      if (typeof body.reportId !== "string" || !/^[\w-]{1,100}$/.test(body.reportId) || body.stage !== stage ||
          typeof total !== "number" || !Number.isSafeInteger(total) || total < Number(row.data.tokens ?? 0)) return answer(409, "stale_report")
      let next = body.next as RunState
      const patch: Dict = { tokens: total, heartbeat: new Date().toISOString(), lastReport: { role: auth.role, payload: JSON.stringify(body) } }
      const fail = typeof body.stop === "string" ? body.stop : undefined
      if (total > project.tokenCap) {
        patch.stop = "token_cap"
        next = stage
      } else if (fail && ["build_failed", "infra_failed", "verify_failed", "publish_failed", "execution_retries_exhausted"].includes(fail)) {
        patch.stop = fail
        next = stage
      } else if (fail === "architecture_return" && stage === "CODE_REVIEW" &&
                 ["missing-done-when", "missing-allowed-paths", "contradictory-architecture"].includes(String(body.category))) {
        patch.stop = fail
        patch.category = body.category
        next = stage
      } else if (fail || (next !== stage && !allowed[stage]?.includes(next))) return answer(409, "transition_denied")
      if (next === "CODE_GEN" && (next !== stage || body.retry === true)) {
        const used = Number(row.data.executionRetries ?? 0)
        if (used >= 3) {
          patch.stop = "execution_retries_exhausted"
          next = stage
        } else patch.executionRetries = used + 1
      }
      if (next === "VERIFY") {
        const built = candidate(body.candidate)
        if (!built || built.baseSha !== intent.baseSha) return answer(409, "invalid_candidate")
        patch.candidate = built
      }
      if (next === "PUBLISH" && stage !== "PUBLISH") {
        if (!sameCandidate(row.data.candidate, body.candidate)) return answer(409, "candidate_mismatch")
        patch.verified = candidate(body.candidate)
      }
      return await update(row, auth, next, patch) ? Response.json({ state: next, stop: patch.stop ?? null }) : answer(409, "phase_changed")
    } catch {
      return answer(503, "run_service_unavailable")
    }
  }
}
