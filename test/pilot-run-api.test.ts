import assert from "node:assert/strict"
import test from "node:test"
import { createRunApi, createOidcVerifier } from "../src/pilot/run-api.ts"
import type { RunRow } from "../src/pilot/run-store.ts"
import type { DispatchIntent } from "../src/pilot/intake.ts"

const repo = "owner/factory"
const workflowRef = `${repo}/.github/workflows/shopup-pilot.yml@refs/heads/main`
const audience = "https://worker.invalid"
const id = "00000000-0000-4000-8000-000000000001"
const intent: DispatchIntent = { runId: id, taskId: "21", boardId: "8", expectedLane: "6", repo: "owner/target", repoId: 456,
  baseBranch: "main", baseSha: "a".repeat(40), correlation: "dcf-id",
  snapshot: { version: 1, spec: "s", architecture: "p", originalArchitecture: "op", holdout: "h", gzip: null, ignoredHeading: false },
}
const candidate = { baseSha: intent.baseSha, headSha: "b".repeat(40), digest: "c".repeat(64) }
const project = { boardId: "8", boardName: "target", repo: intent.repo, repoId: 456, mergeSwitch: false, tokenCap: 200000,
  run: { setup: "npm ci", boot: "npm start", ready: { path: "/health", timeout_seconds: 30 }, env: {}, services: [], checks: [], holdout_checks: [] } }

function fixture() {
  const row: RunRow = { id, fence: "fence", task_id: "21", board_id: "8", state: "CODE_GEN",
    created_at: "", updated_at: "", lease_until: "", data: { actionsRunId: "101", dispatchIntent: intent, expectedLane: "6" } }
  const minted: unknown[] = []
  let lane = "6"
  const api = createRunApi({
    settings: { repo, branch: "main", boardId: "8" },
    async identity(token) {
      if (token !== "build" && token !== "verify" && token !== "publish") throw new Error("invalid token")
      return { repo, workflowRef, runId: "101", runAttempt: "1", event: "workflow_dispatch", role: token }
    },
    store: {
      async getRun() { return row },
      async getProject() { return project },
      async rpc(name, payload) {
        if (name === "pilot_job_update") {
          if (payload.p_expected !== row.state || payload.p_seq !== (row.data.seq ?? 0)) return false
          row.state = payload.p_state as RunRow["state"]
          Object.assign(row.data, payload.p_patch, { seq: Number(payload.p_seq) + 1 })
        }
        return true
      },
    },
    async bind() { return "deny" },
    async currentLane() { return lane },
    async mint(...args) { minted.push(args); return { token: "secret", expires_at: "2026-12-19T13:00:00Z" } },
    async revoke() {},
    async readSnapshot(key) { return new TextEncoder().encode(key) },
  })
  const call = (path: string, role = "build", body: object = {}) => api(new Request(`${audience}/api/internal/runs/${id}/${path}`, {
    method: "POST", headers: { Authorization: `Bearer ${role}`, "Content-Type": "application/json" }, body: JSON.stringify(body),
  }))
  return { row, minted, call, setLane: (value: string) => { lane = value } }
}

test("wrong_role_or_stale_report_is_denied; replay_does_not_double_count", async () => {
  const { row, call } = fixture()
  const report = { reportId: "first", stage: "CODE_GEN", next: "DYNAMIC_ENV", tokens: 10 }
  assert.equal((await call("metrics", "verify", report)).status, 403)
  assert.equal((await call("metrics", "build", report)).status, 200)
  assert.equal((await call("metrics", "build", report)).status, 200)
  assert.equal(row.data.tokens, 10)
  assert.equal(row.data.seq, 1)
  assert.equal((await call("metrics", "build", { ...report, reportId: "stale", tokens: 9 })).status, 409)
})

test("writer_snapshot_has_no_holdout", async () => {
  const { call } = fixture()
  assert.equal(await (await call("snapshots", "build", { role: "architecture" })).text(), "p")
  assert.equal((await call("snapshots", "build", { role: "holdout" })).status, 403)
  assert.equal((await call("snapshots", "build", { role: "originalArchitecture" })).status, 403)
})

test("publish_token_requires_verified_candidate_and_current_lane", async () => {
  const { row, minted, call, setLane } = fixture()
  row.state = "VERIFY"
  row.data.candidate = candidate
  assert.equal((await call("credentials", "publish", { candidate })).status, 409)
  assert.equal((await call("metrics", "verify", { reportId: "verified", stage: "VERIFY", next: "PUBLISH", tokens: 0,
    candidate: { ...candidate, digest: "d".repeat(64) } })).status, 409)
  assert.equal((await call("metrics", "verify", { reportId: "verified", stage: "VERIFY", next: "PUBLISH", tokens: 0, candidate })).status, 200)
  setLane("9")
  assert.equal((await call("credentials", "publish", { candidate })).status, 409)
  setLane("6")
  assert.equal((await call("credentials", "publish", { candidate })).status, 200)
  assert.deepEqual(minted, [["owner/target", { contents: "write", pull_requests: "write" }, 456]])
  assert.deepEqual(row.data.publishIntent, candidate)
})

test("a case-equivalent factory repo never reaches target credential mint", async () => {
  const { row, call, minted } = fixture()
  row.data.dispatchIntent = { ...intent, repo: repo.toUpperCase() }
  const response = await call("credentials")
  assert.equal((await response.json()).error, "dispatch_intent_unavailable")
  assert.deepEqual(minted, [])
})

test("OIDC verifier requires GitHub signature, issuer, audience, freshness and role", async () => {
  const keys = await crypto.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048,
    publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"])
  const now = 1_800_000_000
  const verify = createOidcVerifier({ audience, now: () => now,
    fetch: async () => Response.json({ keys: [{ ...await crypto.subtle.exportKey("jwk", keys.publicKey), alg: "RS256", kid: "id" }] }) })
  const enc = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url")
  async function token(extra: object = {}, invalidSignature = false) {
    const body = `${enc({ alg: "RS256", kid: "id" })}.${enc({
      iss: "https://token.actions.githubusercontent.com", aud: audience, exp: now + 60, nbf: now - 1,
      repository: repo, workflow_ref: workflowRef, run_id: "101", run_attempt: "1", event_name: "workflow_dispatch",
      environment: "shopup-pilot-build", ...extra,
    })}`
    const signature = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", keys.privateKey, new TextEncoder().encode(body)))
    if (invalidSignature) signature[0] = signature[0]! ^ 1
    return `${body}.${Buffer.from(signature).toString("base64url")}`
  }
  assert.equal((await verify(await token())).role, "build")
  for (const claims of [{ iss: "wrong" }, { aud: "wrong" }, { exp: now }, { environment: "other" }]) {
    await assert.rejects(verify(await token(claims)))
  }
  await assert.rejects(verify(await token({}, true)))
})
