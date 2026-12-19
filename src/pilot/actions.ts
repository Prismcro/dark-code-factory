import { createSign } from "node:crypto"
import type { DispatchIntent } from "./intake.ts"
import type { createRunStore } from "./run-store.ts"

export const workflowFile = "shopup-pilot.yml"
export const githubApiVersion = "2026-03-10"
export type JobRole = "build" | "verify" | "publish"
export type JobIdentity = { repo: string; workflowRef: string; event: string; runId: string; runAttempt: string; role: JobRole }
export type RunMetadata = {
  id: number; run_attempt: number; event: string; actor: { id: number }; head_branch: string
  path: string; display_title: string; status?: string; conclusion?: string | null
}
export type DispatchObservation = { phase: "sending" | "ambiguous" | "rejected" } | { phase: "sent"; runId: string }
type Settings = { repo: string; branch: string; appActorId?: string }
type Permissions = { actions?: "read" | "write"; contents?: "read" | "write"; pull_requests?: "read" | "write" }

export class GitHubResponseError extends Error {
  readonly status: number
  constructor(status: number) {
    super(`GitHub returned ${status}`)
    this.status = status
  }
}

export function trustedIdentity(settings: Settings, identity: JobIdentity): boolean {
  return identity.repo === settings.repo && identity.event === "workflow_dispatch" && identity.runAttempt === "1" &&
    /^[1-9]\d*$/.test(identity.runId) &&
    identity.workflowRef === `${settings.repo}/.github/workflows/${workflowFile}@refs/heads/${settings.branch}`
}

export function mayBind(settings: Settings, intent: DispatchIntent, identity: JobIdentity,
  observation: DispatchObservation, metadata?: RunMetadata): "wait" | "deny" | "bind" {
  if (!trustedIdentity(settings, identity) || identity.role !== "build") return "deny"
  if (observation.phase === "sending") return "wait"
  if (observation.phase === "sent") return observation.runId === identity.runId ? "bind" : "deny"
  if (observation.phase !== "ambiguous" || !settings.appActorId || !metadata) return "deny"
  return String(metadata.id) === identity.runId && metadata.run_attempt === 1 &&
    metadata.event === "workflow_dispatch" && String(metadata.actor?.id) === settings.appActorId &&
    metadata.head_branch === settings.branch && metadata.path === `.github/workflows/${workflowFile}` &&
    metadata.display_title === `ShopUp ${intent.correlation}` ? "bind" : "deny"
}

export function createGitHubApp(options: { id: string; privateKey: string; fetch?: typeof fetch }) {
  const fetcher = options.fetch ?? fetch
  function jwt() {
    const now = Math.floor(Date.now() / 1000)
    const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url")
    const part = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({ iat: now - 60, exp: now + 540, iss: options.id })}`
    return `${part}.${createSign("RSA-SHA256").update(part).sign(options.privateKey, "base64url")}`
  }
  async function withToken(token: string, path: string, init?: RequestInit): Promise<Response> {
    const url = new URL(path, "https://api.github.com")
    if (url.origin !== "https://api.github.com" || !path.startsWith("/")) throw new Error("Invalid GitHub API path")
    const response = await fetcher(url, {
      ...init,
      redirect: "error",
      headers: {
        Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json",
        "X-GitHub-Api-Version": githubApiVersion, "Content-Type": "application/json",
      },
    })
    if (!response.ok) throw new GitHubResponseError(response.status)
    return response
  }
  async function mint(repo: string, permissions: Permissions, repositoryId?: number): Promise<{ token: string; expires_at: string }> {
    if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error("Invalid GitHub repository")
    const app = jwt()
    const { id } = await (await withToken(app, `/repos/${repo}/installation`)).json() as { id: number }
    if (!Number.isSafeInteger(id) || id < 1) throw new Error("Invalid installation ID")
    const result = await (await withToken(app, `/app/installations/${id}/access_tokens`, {
      method: "POST",
      body: JSON.stringify({ ...(repositoryId === undefined
        ? { repositories: [repo.split("/")[1]] } : { repository_ids: [repositoryId] }), permissions }),
    })).json() as { token: string; expires_at: string }
    if (!result.token || !Number.isFinite(Date.parse(result.expires_at))) throw new Error("GitHub omitted installation credentials")
    return result
  }
  async function revoke(token: string) {
    try { await withToken(token, "/installation/token", { method: "DELETE" }) }
    catch (error) {
      if (!(error instanceof GitHubResponseError && (error.status === 401 || error.status === 404))) throw error
    }
  }
  return {
    mint, revoke, withToken,
    async request(repo: string, path: string, init?: RequestInit, permissions: Permissions = { actions: "write" }, repositoryId?: number) {
      const { token } = await mint(repo, permissions, repositoryId)
      try { return await withToken(token, path, init) }
      finally {
        // These short-lived control-plane tokens never leave the Worker. A failed
        // best-effort revoke cannot turn an accepted dispatch into a retry.
        await revoke(token).catch(() => undefined)
      }
    },
  }
}

export function createActions(settings: Settings & { github: Pick<ReturnType<typeof createGitHubApp>, "request"> }) {
  const { github, repo } = settings
  return {
    async repositoryId(name: string): Promise<number> {
      const info = await (await github.request(name, `/repos/${name}`, undefined,
        { contents: "read" })).json() as { id: number; full_name: string }
      if (!Number.isSafeInteger(info.id) || info.id < 1 || info.full_name?.toLowerCase() !== name.toLowerCase()) {
        throw new Error("GitHub repository identity did not match the registration")
      }
      return info.id
    },
    async base(target: string): Promise<{ branch: string; sha: string }> {
      const metadata = await (await github.request(target, `/repos/${target}`, undefined, { contents: "read" })).json() as { default_branch: string }
      if (!metadata.default_branch) throw new Error("Target has no default branch")
      const tip = await (await github.request(target, `/repos/${target}/commits/${encodeURIComponent(metadata.default_branch)}`, undefined,
        { contents: "read" })).json() as { sha: string }
      if (!/^[a-f0-9]{40}$/.test(tip.sha)) throw new Error("Invalid target base SHA")
      return { branch: metadata.default_branch, sha: tip.sha }
    },
    async dispatch(intent: DispatchIntent): Promise<DispatchObservation> {
      try {
        const response = await github.request(repo, `/repos/${repo}/actions/workflows/${workflowFile}/dispatches`, {
          method: "POST",
          body: JSON.stringify({ ref: settings.branch, inputs: { run_id: intent.runId, correlation: intent.correlation } }),
        })
        if (response.status !== 200) return { phase: "ambiguous" }
        const result = await response.json() as { workflow_run_id: number }
        return Number.isSafeInteger(result.workflow_run_id) && result.workflow_run_id > 0
          ? { phase: "sent", runId: String(result.workflow_run_id) }
          : { phase: "ambiguous" }
      } catch (error) {
        // A timeout or server-side failure can occur after acceptance. Only
        // definite request refusals are safe to classify as not dispatched.
        return error instanceof GitHubResponseError && [401, 403, 404, 422].includes(error.status)
          ? { phase: "rejected" }
          : { phase: "ambiguous" }
      }
    },
    async run(id: string): Promise<RunMetadata> {
      if (!/^[1-9]\d*$/.test(id)) throw new Error("Invalid Actions run ID")
      return (await github.request(repo, `/repos/${repo}/actions/runs/${id}`, undefined, { actions: "read" })).json() as Promise<RunMetadata>
    },
    async cancel(id: string) {
      if (!/^[1-9]\d*$/.test(id)) throw new Error("Invalid Actions run ID")
      await github.request(repo, `/repos/${repo}/actions/runs/${id}/cancel`, { method: "POST" })
    },
  }
}

export function createDispatchCoordinator(settings: Settings,
  store: Pick<ReturnType<typeof createRunStore>, "rpc" | "getRun">,
  actions: Pick<ReturnType<typeof createActions>, "dispatch" | "run">) {
  return {
    async dispatch(intent: DispatchIntent) {
      if (await store.rpc<boolean>("pilot_begin_dispatch", { p_run: intent.runId })) {
        const result = await actions.dispatch(intent)
        await store.rpc<boolean>("pilot_record_dispatch", { p_run: intent.runId, p_result: result })
        return
      }
      const current = await store.getRun(intent.runId)
      const sentAt = Date.parse(String(current?.data.sentAt))
      if ((current?.data.dispatch as DispatchObservation | undefined)?.phase === "sending" && Date.now() - sentAt > 120_000) {
        await store.rpc<boolean>("pilot_record_dispatch", { p_run: intent.runId, p_result: { phase: "ambiguous" } })
      }
    },
    async bindFirstAttempt(intent: DispatchIntent, identity: JobIdentity): Promise<"wait" | "deny" | "bind"> {
      const row = await store.getRun(intent.runId)
      const observation = row?.data.dispatch as DispatchObservation | undefined
      if (!row || !observation || row.state !== "DISPATCHED") return "deny"
      const metadata = (observation.phase === "ambiguous" || observation.phase === "sending") &&
        settings.appActorId && trustedIdentity(settings, identity) && identity.role === "build"
        ? await actions.run(identity.runId)
        : undefined
      const fallback = observation.phase === "ambiguous" || (observation.phase === "sending" && metadata &&
        mayBind(settings, intent, identity, { phase: "ambiguous" }, metadata) === "bind")
      if (fallback && observation.phase === "sending") {
        await store.rpc<boolean>("pilot_record_dispatch", { p_run: intent.runId, p_result: { phase: "ambiguous" } })
      }
      const decision = mayBind(settings, intent, identity, fallback ? { phase: "ambiguous" } : observation, metadata)
      if (decision !== "bind") return decision
      return await store.rpc<boolean>("pilot_bind_action", {
        p_run: intent.runId, p_actions: identity.runId, p_fallback: Boolean(fallback),
      }) ? "bind" : "wait"
    },
  }
}
