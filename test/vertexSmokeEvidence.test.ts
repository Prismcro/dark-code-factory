import assert from "node:assert/strict"
import test from "node:test"
import { assertSmokeRunEvidence } from "../src/vertex/smokeEvidence.ts"

test("assertSmokeRunEvidence_requires_vertex_smoke_success", () => {
  assert.throws(() =>
    assertSmokeRunEvidence({
      environment: "dev",
      projectId: "p",
      ref: "refs/heads/feature/x",
      smokeRunId: "1",
      workflow: "other",
      conclusion: "success",
    }),
  )
  assert.throws(() =>
    assertSmokeRunEvidence({
      environment: "dev",
      projectId: "p",
      ref: "refs/heads/feature/x",
      smokeRunId: "1",
      workflow: "vertex-smoke",
      conclusion: "failure",
    }),
  )
})