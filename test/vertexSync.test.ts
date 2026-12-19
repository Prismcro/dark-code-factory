import assert from "node:assert/strict"
import test from "node:test"
import type { VertexGithubVariable } from "../src/vertex/env.ts"
import { syncPhase, partitionGithubOutputs } from "../src/vertex/sync.ts"

const FULL: Record<string, string> = {
  VERTEX_PROJECT_ID: "proj-dev",
  VERTEX_LOCATION: "global",
  VERTEX_RESPONSES_BASE_URL:
    "https://aiplatform.googleapis.com/v1/projects/proj-dev/locations/global/publishers/openai/v1",
  VERTEX_WIF_PROVIDER: "projects/1/locations/global/workloadIdentityPools/p/providers/github-deploy",
  VERTEX_INVOKE_WIF_PROVIDER:
    "projects/1/locations/global/workloadIdentityPools/p/providers/github-invoke",
  VERTEX_DEPLOY_SERVICE_ACCOUNT: "deploy@proj-dev.iam.gserviceaccount.com",
  VERTEX_INVOKE_SERVICE_ACCOUNT: "invoke@proj-dev.iam.gserviceaccount.com",
  VERTEX_STATE_BUCKET: "state-dev",
  DCF_DEMO_WRITER_MODEL: "muse-ember-1.1",
  DCF_DEMO_REVIEWER_MODEL: "gemini-3.7-flash",
}

function memGh() {
  const store = new Map<string, string>()
  const key = (env: string, name: string) => `${env}:${name}`
  return {
    writer: async (environment: string, name: VertexGithubVariable, value: string) => {
      store.set(key(environment, name), value)
    },
    reader: async (environment: string, name: VertexGithubVariable) => store.get(key(environment, name)),
    store,
  }
}

test("unexpectedKey_rejected", () => {
  assert.throws(() => partitionGithubOutputs({ ...FULL, EXTRA: "x" }))
})

test("bootstrap_writes_only_bootstrap_keys", async () => {
  const gh = memGh()
  await syncPhase("bootstrap", "dev", FULL, gh.writer, gh.reader)
  assert.equal(await gh.reader("dev", "VERTEX_PROJECT_ID"), "proj-dev")
  assert.equal(await gh.reader("dev", "VERTEX_LOCATION"), undefined)
  assert.equal(await gh.reader("dev", "DCF_DEMO_WRITER_MODEL"), undefined)
})

test("runtime_writes_role_models", async () => {
  const gh = memGh()
  await syncPhase("runtime", "dev", FULL, gh.writer, gh.reader)
  assert.equal(await gh.reader("dev", "DCF_DEMO_WRITER_MODEL"), "muse-ember-1.1")
  assert.equal(await gh.reader("dev", "DCF_DEMO_REVIEWER_MODEL"), "gemini-3.7-flash")
  assert.equal(await gh.reader("dev", "VERTEX_WIF_PROVIDER"), undefined)
})

test("seed_onlyMissing", async () => {
  const gh = memGh()
  await gh.writer("dev", "VERTEX_PROJECT_ID", "keep")
  await syncPhase("seed", "dev", FULL, gh.writer, gh.reader)
  assert.equal(await gh.reader("dev", "VERTEX_PROJECT_ID"), "keep")
  assert.equal(await gh.reader("dev", "VERTEX_LOCATION"), "UNSET")
})

test("syncPhase_rejects_unknown_phase", async () => {
  const gh = memGh()
  await assert.rejects(() =>
    syncPhase("activate" as unknown as import("../src/vertex/sync.ts").SyncPhase, "dev", FULL, gh.writer, gh.reader),
  )
})