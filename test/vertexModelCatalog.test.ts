import assert from "node:assert/strict"
import test from "node:test"
import { loadVertexModels } from "../src/vertex/inventory.ts"
import { catalogMismatch } from "../src/vertex/modelCatalog.ts"

test("catalog_matches_repo_allowlist_json", () => {
  for (const model of loadVertexModels().models) {
    assert.equal(catalogMismatch(model), null)
  }
})