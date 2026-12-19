#!/usr/bin/env node
import fs from "node:fs"
import { loadVertexModels, type VertexModelRecord } from "../src/vertex/inventory.ts"
import { validateChangedModels, type ModelRouteLookup } from "../src/vertex/modelValidation.ts"
import { catalogMismatch } from "../src/vertex/modelCatalog.ts"

const lookup: ModelRouteLookup = async (model) => {
  const mismatch = catalogMismatch(model)
  if (mismatch) {
    if (mismatch.startsWith("unknown model")) {
      return { ok: false, kind: "entitlement", detail: mismatch }
    }
    return { ok: false, kind: "unsupported-route", detail: mismatch }
  }
  return { ok: true }
}

async function main(): Promise<void> {
  const prevPath = process.argv[2]
  const nextPath = process.argv[3] ?? "config/vertex-models.json"
  const previous: VertexModelRecord[] = prevPath
    ? (JSON.parse(fs.readFileSync(prevPath, "utf8")) as { models: VertexModelRecord[] }).models
    : []
  const current = loadVertexModels(nextPath).models
  const failures = await validateChangedModels(previous, current, lookup)
  if (failures.length > 0) {
    for (const f of failures) {
      if (f.kind === "unknown-model") console.error(`unknown model: ${f.name}`)
      else if (f.kind === "unsupported-route") {
        console.error(`unsupported route for ${f.name} (${f.publisher})`)
      } else console.error(`${f.kind} for ${f.name}: ${"detail" in f ? f.detail : ""}`)
    }
    process.exit(1)
  }
  console.log("vertex model validation ok")
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : String(e))
  process.exit(1)
})