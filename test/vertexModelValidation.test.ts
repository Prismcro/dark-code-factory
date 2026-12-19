import assert from "node:assert/strict"
import test from "node:test"
import {
  validateChangedModels,
  isPolicyDenialEvidence,
  type ModelRouteLookup,
} from "../src/vertex/modelValidation.ts"
import { loadVertexModels } from "../src/vertex/inventory.ts"

const models = loadVertexModels().models

test("validateChangedModels_typoReportsName", async () => {
  const current = models.map((m) => (m.name === "muse-ember-1.1" ? { ...m, name: "muse-ember-1.2" } : m))
  const lookup: ModelRouteLookup = async (m) =>
    m.name === "muse-ember-1.2"
      ? { ok: false, kind: "entitlement", detail: "not entitled" }
      : { ok: true }
  const failures = await validateChangedModels(models, current, lookup)
  assert.ok(failures.some((f) => f.name === "muse-ember-1.2"))
})

test("validateChangedModels_wrongPublisherRoute", async () => {
  const lookup: ModelRouteLookup = async (m) =>
    m.publisher === "meta"
      ? { ok: false, kind: "unsupported-route", detail: "route" }
      : { ok: true }
  const failures = await validateChangedModels([], models, lookup)
  assert.ok(failures.some((f) => f.kind === "unsupported-route" && f.name === "muse-ember-1.1"))
})

test("isPolicyDenialEvidence_rejectsGeneric403", () => {
  assert.equal(isPolicyDenialEvidence(403, "Permission denied", "entitlement"), false)
  assert.equal(isPolicyDenialEvidence(403, "blocked by org policy", "entitlement"), true)
})