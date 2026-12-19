import assert from "node:assert/strict"
import test from "node:test"
import {
  checkVertexEnv,
  isInvalidVertexValue,
  vertexPreflightMessage,
  wrongEnvironmentKeys,
} from "../src/vertex/env.ts"

test("deployBootstrapOnly_hasNoErrors_whenBootstrapKeysSet", () => {
  const env = {
    VERTEX_PROJECT_ID: "proj-dev",
    VERTEX_WIF_PROVIDER: "projects/1/locations/global/workloadIdentityPools/p/providers/gh-deploy",
    VERTEX_DEPLOY_SERVICE_ACCOUNT: "dcf-vertex-deploy@proj-dev.iam.gserviceaccount.com",
    VERTEX_STATE_BUCKET: "dcf-vertex-dev-state",
    VERTEX_INVOKE_SERVICE_ACCOUNT: "invoke@proj-dev.iam.gserviceaccount.com",
  }
  assert.deepEqual(checkVertexEnv("deploy", "dev", env), [])
})

test("smoke_ok_without_provider_activation_var", () => {
  const env = {
    VERTEX_PROJECT_ID: "proj-dev",
    VERTEX_INVOKE_WIF_PROVIDER:
      "projects/1/locations/global/workloadIdentityPools/p/providers/gh-invoke",
    VERTEX_INVOKE_SERVICE_ACCOUNT: "invoke@proj-dev.iam.gserviceaccount.com",
    VERTEX_LOCATION: "global",
    VERTEX_RESPONSES_BASE_URL:
      "https://aiplatform.googleapis.com/v1/projects/p/locations/global/publishers/openai/v1",
    DCF_DEMO_WRITER_MODEL: "muse-ember-1.1",
    DCF_DEMO_REVIEWER_MODEL: "gemini-3.7-flash",
  }
  assert.deepEqual(checkVertexEnv("smoke", "dev", env), [])
})

test("smoke_lists_each_missing_role_or_wif", () => {
  const base = {
    VERTEX_PROJECT_ID: "proj-dev",
    VERTEX_INVOKE_WIF_PROVIDER:
      "projects/1/locations/global/workloadIdentityPools/p/providers/gh-invoke",
    VERTEX_INVOKE_SERVICE_ACCOUNT: "invoke@proj-dev.iam.gserviceaccount.com",
    VERTEX_LOCATION: "global",
    VERTEX_RESPONSES_BASE_URL:
      "https://aiplatform.googleapis.com/v1/projects/p/locations/global/publishers/openai/v1",
    DCF_DEMO_WRITER_MODEL: "muse-ember-1.1",
    DCF_DEMO_REVIEWER_MODEL: "gemini-3.7-flash",
  }
  assert.deepEqual(checkVertexEnv("smoke", "dev", { ...base, DCF_DEMO_WRITER_MODEL: "" }), [
    "DCF_DEMO_WRITER_MODEL",
  ])
  assert.deepEqual(checkVertexEnv("smoke", "dev", { ...base, DCF_DEMO_REVIEWER_MODEL: "UNSET" }), [
    "DCF_DEMO_REVIEWER_MODEL",
  ])
  assert.deepEqual(
    checkVertexEnv("smoke", "dev", { ...base, VERTEX_INVOKE_WIF_PROVIDER: undefined }),
    ["VERTEX_INVOKE_WIF_PROVIDER"],
  )
})

test("missingBlankUnset_listsEveryBadKey", () => {
  const env = {
    VERTEX_PROJECT_ID: "",
    VERTEX_LOCATION: "   ",
    VERTEX_WIF_PROVIDER: "UNSET",
    VERTEX_DEPLOY_SERVICE_ACCOUNT: "a@b.iam.gserviceaccount.com",
    VERTEX_STATE_BUCKET: "bucket",
    VERTEX_RESPONSES_BASE_URL:
      "https://aiplatform.googleapis.com/v1/projects/p/locations/global/publishers/openai/v1",
    VERTEX_INVOKE_SERVICE_ACCOUNT: "invoke@p.iam.gserviceaccount.com",
    VERTEX_INVOKE_WIF_PROVIDER:
      "projects/1/locations/global/workloadIdentityPools/p/providers/gh-invoke",
    DCF_DEMO_WRITER_MODEL: "muse-ember-1.1",
    DCF_DEMO_REVIEWER_MODEL: "gemini-3.7-flash",
  }
  const bad = checkVertexEnv("deploy", "dev", env)
  assert.ok(bad.includes("VERTEX_PROJECT_ID"))
  assert.ok(bad.includes("VERTEX_WIF_PROVIDER"))
  const msg = vertexPreflightMessage("dev", bad)
  assert.match(msg, /Run the OpenTofu output sync/)
})

test("wrongEnvironment_rejectsProdValuesInDev", () => {
  const bindings = {
    dev: {
      projectId: "proj-dev",
      deployServiceAccount: "deploy@proj-dev.iam.gserviceaccount.com",
      invokeServiceAccount: "invoke@proj-dev.iam.gserviceaccount.com",
      stateBucket: "state-dev",
    },
    prod: {
      projectId: "proj-prod",
      deployServiceAccount: "deploy@proj-prod.iam.gserviceaccount.com",
      invokeServiceAccount: "invoke@proj-prod.iam.gserviceaccount.com",
      stateBucket: "state-prod",
    },
  }
  const env = {
    VERTEX_PROJECT_ID: "proj-prod",
    VERTEX_DEPLOY_SERVICE_ACCOUNT: "deploy@proj-prod.iam.gserviceaccount.com",
    VERTEX_INVOKE_SERVICE_ACCOUNT: "invoke@proj-prod.iam.gserviceaccount.com",
    VERTEX_STATE_BUCKET: "state-prod",
  }
  const wrong = wrongEnvironmentKeys("dev", env, bindings)
  assert.ok(wrong.includes("VERTEX_PROJECT_ID"))
  assert.ok(wrong.includes("VERTEX_DEPLOY_SERVICE_ACCOUNT"))
})

test("isInvalidVertexValue", () => {
  assert.equal(isInvalidVertexValue(undefined), true)
  assert.equal(isInvalidVertexValue("UNSET"), true)
  assert.equal(isInvalidVertexValue("unset"), true)
  assert.equal(isInvalidVertexValue("ok"), false)
})