import assert from "node:assert/strict"
import test from "node:test"
import {
  assertInventorySane,
  loadVertexEnvironments,
  loadVertexModels,
} from "../src/vertex/inventory.ts"

test("inventory_hasBothModelsAndEnvironments", () => {
  const envFile = loadVertexEnvironments()
  const models = loadVertexModels()
  assert.equal(models.models.length, 2)
  assert.ok(envFile.environments.dev)
  assert.ok(envFile.environments.prod)
  assert.deepEqual(assertInventorySane(envFile, models), [])
})

test("inventory_rejectsDuplicateModelNames", () => {
  const envFile = loadVertexEnvironments()
  const models = loadVertexModels()
  const broken = { models: [...models.models, { ...models.models[0]! }] }
  assert.ok(assertInventorySane(envFile, broken).some((e) => e.includes("duplicate")))
})