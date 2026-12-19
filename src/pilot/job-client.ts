import { execFileSync } from "node:child_process"
import { createHash, randomUUID } from "node:crypto"
import { mkdirSync, readFileSync } from "node:fs"
import { join } from "node:path"
import type { RunBlock } from "../registry/types.ts"
import type { CandidateIdentity } from "./run-api.ts"
import type { RunState } from "./run-store.ts"
import type { PullRecord } from "./sweep.ts"

export type JobAccess = {
  token: string; repo: string; taskId: string; baseBranch: string; baseSha: string; run: RunBlock
  tokens: number; tokenCap: number; candidate: CandidateIdentity | null; priorPr: PullRecord | null
}

export function required(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`Missing ${name}`)
  return value
}

export function git(cwd: string, args: string[], token?: string): string {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_COUNT: token ? "1" : "0",
    ...(token ? { GIT_CONFIG_KEY_0: "http.https://github.com/.extraHeader",
      GIT_CONFIG_VALUE_0: `Authorization: Basic ${Buffer.from(`x-access-token:${token}`).toString("base64")}` } : {}),
  }
  try {
    return execFileSync("git", ["-c", "core.hooksPath=/dev/null", "-c", "http.followRedirects=false", ...args], {
      cwd, env, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], timeout: 90_000, maxBuffer: 8 * 1024 * 1024,
    })
  } catch {
    // Do not surface remote output or credential-bearing environment.
    throw new Error(`Pilot git ${args[0]} failed`)
  }
}

export function exportTree(cwd: string, sha: string, target: string) {
  if (!/^[a-f0-9]{40}$/.test(sha)) throw new Error("Invalid target export")
  mkdirSync(target, { recursive: true })
  const index = `${target}.index`
  const env = { ...process.env, GIT_INDEX_FILE: index, GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" }
  execFileSync("git", ["read-tree", sha], { cwd, env, timeout: 30_000, stdio: "pipe" })
  execFileSync("git", ["checkout-index", "-a", `--prefix=${target}/`], { cwd, env, timeout: 30_000, stdio: "pipe" })
}

export function branchName(runId: string, taskId: string): string {
  if (!/^[a-f0-9-]{36}$/.test(runId) || !/^[1-9]\d*$/.test(taskId)) throw new Error("Invalid pilot branch identity")
  return `dcf/${taskId}/${runId}`
}

export function checkoutTarget(parent: string, access: JobAccess, runId: string) {
  if (!/^[\w.-]+\/[\w.-]+$/.test(access.repo) || !/^[a-f0-9]{40}$/.test(access.baseSha)) throw new Error("Invalid target identity")
  const target = join(parent, "repo")
  mkdirSync(target)
  git(target, ["init", "-q"])
  git(target, ["remote", "add", "origin", `https://github.com/${access.repo}.git`])
  git(target, ["fetch", "--no-tags", "origin", access.baseSha], access.token)
  git(target, ["checkout", "-q", "-b", branchName(runId, access.taskId), access.baseSha])
  return target
}

export const digestBundle = (file: string) => createHash("sha256").update(readFileSync(file)).digest("hex")

export function makeJobClient(runId: string) {
  if (!/^[a-f0-9-]{36}$/.test(runId)) throw new Error("Invalid Worker run ID")
  const origin = new URL(required("PILOT_WORKER_URL"))
  if (origin.protocol !== "https:" || origin.href !== `${origin.origin}/`) throw new Error("Invalid Worker origin")
  const oidc = new URL(required("ACTIONS_ID_TOKEN_REQUEST_URL"))
  if (oidc.protocol !== "https:") throw new Error("Invalid GitHub OIDC endpoint")
  oidc.searchParams.set("audience", origin.origin)

  async function call(endpoint: string, payload: object) {
    const response = await fetch(oidc, { redirect: "error", signal: AbortSignal.timeout(10_000),
      headers: { Authorization: `Bearer ${required("ACTIONS_ID_TOKEN_REQUEST_TOKEN")}` } })
    if (!response.ok) throw new Error("Pilot OIDC request rejected")
    const token = (await response.json() as { value: string }).value
    return fetch(new URL(`/api/internal/runs/${runId}/${endpoint}`, origin), {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(25_000),
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" }, body: JSON.stringify(payload),
    })
  }

  const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
  return {
    async credentials(candidate?: CandidateIdentity) {
      for (let attempt = 0; attempt < 12; attempt++) {
        const response = await call("credentials", { candidate })
        if (response.ok) {
          const access = await response.json() as JobAccess
          console.log(`::add-mask::${access.token}`)
          return access
        }
        if (response.status !== 409) throw new Error(`Pilot credential request refused (${response.status})`)
        await pause(5000)
      }
      throw new Error("Pilot credential phase did not become ready")
    },
    async snapshot(role: string) {
      const response = await call("snapshots", { role })
      if (response.status === 204) return null
      if (!response.ok) throw new Error(`Pilot ${role} snapshot refused`)
      return new Uint8Array(await response.arrayBuffer())
    },
    async report(stage: RunState, next: RunState, detail: object) {
      const message = { reportId: randomUUID(), stage, next, ...detail }
      for (let attempt = 0; attempt < 3; attempt++) {
        const response = await call("metrics", message).catch(() => null)
        if (response?.ok) return
        if (response && response.status < 500) throw new Error(`Pilot phase report refused (${response.status})`)
        await pause(1000)
      }
      throw new Error("Pilot phase acknowledgement unavailable")
    },
    async publishOutcome(outcome: { headSha: string; prUrl: string; prNumber: number }) {
      for (let attempt = 0; attempt < 3; attempt++) {
        const response = await call("publish-outcome", outcome).catch(() => null)
        if (response?.ok) return
        if (response && response.status < 500) throw new Error(`Pilot publish report refused (${response.status})`)
        await pause(1000)
      }
      throw new Error("Pilot publish acknowledgement unavailable")
    },
  }
}
