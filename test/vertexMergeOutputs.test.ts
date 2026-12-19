import assert from "node:assert/strict"
import test from "node:test"
import {
  mergeGithubOutputMaps,
  assertExactGithubOutputMap,
  parseTofuGithubMap,
} from "../src/vertex/mergeOutputs.ts"
import { validateOutputsForEnvironment } from "../src/vertex/expectedOutputs.ts"

test("mergeGithubOutputMaps_detects_conflict", () => {
  assert.throws(() =>
    mergeGithubOutputMaps(
      { VERTEX_PROJECT_ID: "a" },
      { VERTEX_PROJECT_ID: "b" },
    ),
  )
})

test("assertExactGithubOutputMap_requires_eleven_keys", () => {
  assert.throws(() => assertExactGithubOutputMap({ VERTEX_PROJECT_ID: "p" }))
})

test("parseTofuGithubMap_nested_value", () => {
  const m = parseTofuGithubMap({
    github_environment_variables: { value: { VERTEX_PROJECT_ID: "p" } },
  })
  assert.equal(m.VERTEX_PROJECT_ID, "p")
})

test("validateOutputsForEnvironment_matches_config", () => {
  const map = {
    DCF_DEMO_WRITER_MODEL: "muse-ember-1.1",
    DCF_DEMO_REVIEWER_MODEL: "gemini-3.7-flash",
    VERTEX_LOCATION: "global",
  }
  assert.deepEqual(validateOutputsForEnvironment("dev", map), [])
})