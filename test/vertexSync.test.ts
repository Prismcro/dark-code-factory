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
  DCF_DEMO_PROVIDER: "vertex",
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

test("interruptedPublish_providerUnpublishedUntilReadback", async () => {
  const gh = memGh()
  await syncPhase("bootstrap", "dev", FULL, gh.writer, gh.reader)
  await syncPhase("runtime", "dev", FULL, gh.writer, gh.reader)
  let activateFailed = false
  try {
    await syncPhase("activate", "dev", FULL, gh.writer, gh.reader, {
      environment: "dev",
      projectId: "wrong",
      ref: "refs/heads/feature/x",
      smokeRunId: "1",
      workflow: "vertex-smoke",
      conclusion: "success",
    })
  } catch {
    activateFailed = true
  }
  assert.equal(activateFailed, true)
  assert.notEqual((await gh.reader("dev", "DCF_DEMO_PROVIDER"))?.trim(), "vertex")
  await syncPhase("activate", "dev", FULL, gh.writer, gh.reader, {
    environment: "dev",
    projectId: "proj-dev",
    ref: "refs/heads/feature/vertex-ai-inference",
    smokeRunId: "2",
    workflow: "vertex-smoke",
    conclusion: "success",
  })
  assert.equal(await gh.reader("dev", "DCF_DEMO_PROVIDER"), "vertex")
})

test("wrongScope_activateFails", async () => {
  const gh = memGh()
  await syncPhase("bootstrap", "dev", FULL, gh.writer, gh.reader)
  await syncPhase("runtime", "dev", FULL, gh.writer, gh.reader)
  await assert.rejects(() =>
    syncPhase("activate", "prod", FULL, gh.writer, gh.reader, {
      environment: "prod",
      projectId: "proj-dev",
      ref: "refs/heads/feature/r",
      smokeRunId: "1",
      workflow: "vertex-smoke",
      conclusion: "success",
    }),
  )
  assert.equal(await gh.reader("prod", "DCF_DEMO_PROVIDER"), undefined)
})

test("activate_untrusted_ref_rejected", async () => {
  const gh = memGh()
  await syncPhase("bootstrap", "dev", FULL, gh.writer, gh.reader)
  await syncPhase("runtime", "dev", FULL, gh.writer, gh.reader)
  await assert.rejects(() =>
    syncPhase("activate", "dev", FULL, gh.writer, gh.reader, {
      environment: "dev",
      projectId: "proj-dev",
      ref: "refs/heads/untrusted",
      smokeRunId: "1",
      workflow: "vertex-smoke",
      conclusion: "success",
    }),
  )
})

test("seed_onlyMissing", async () => {
  const gh = memGh()
  await gh.writer("dev", "VERTEX_PROJECT_ID", "keep")
  await syncPhase("seed", "dev", FULL, gh.writer, gh.reader)
  assert.equal(await gh.reader("dev", "VERTEX_PROJECT_ID"), "keep")
  assert.equal(await gh.reader("dev", "VERTEX_LOCATION"), "UNSET")
})