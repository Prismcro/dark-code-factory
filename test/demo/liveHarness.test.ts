import assert from "node:assert/strict"
import test from "node:test"
import {
  resolveHarnessLiveMode,
  assertLiveVertexReady,
  factoryRepoGuard,
} from "../../src/demo/liveIntent.ts"
import { checkVertexEnv } from "../../src/vertex/env.ts"

test("resolveHarnessLiveMode_issuesNeverSelectProd", () => {
  assert.equal(
    resolveHarnessLiveMode({ GITHUB_EVENT_NAME: "issues", VERTEX_ENVIRONMENT: "prod" }),
    "live-dev",
  )
})

test("resolveHarnessLiveMode_issueIsLiveDev", () => {
  assert.equal(
    resolveHarnessLiveMode({ GITHUB_EVENT_NAME: "issues" }),
    "live-dev",
  )
})

test("liveHarness_missingProviderFailsBeforeInference", () => {
  const mode = resolveHarnessLiveMode({ GITHUB_EVENT_NAME: "issues" })
  const env = { DCF_DEMO_PROVIDER: "UNSET", VERTEX_PROJECT_ID: "p" }
  const bad = checkVertexEnv("live", "dev", env as NodeJS.ProcessEnv)
  assert.throws(() => assertLiveVertexReady(mode, bad, "dev"), /blocked/)
  const prev = process.env.DCF_DEMO_PROVIDER
  process.env.DCF_DEMO_PROVIDER = "stub"
  try {
    assert.throws(() => assertLiveVertexReady(mode, [], "dev"), /DCF_DEMO_PROVIDER/)
  } finally {
    process.env.DCF_DEMO_PROVIDER = prev
  }
})

test("factoryRepoGuard_caseInsensitive", () => {
  assert.throws(
    () => factoryRepoGuard("Prismcro/Dark-Code-Factory", "prismcro/dark-code-factory"),
    /factory repository/,
  )
})