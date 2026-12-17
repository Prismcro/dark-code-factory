#!/usr/bin/env node
import fs from "node:fs"
import { loadVertexModels, type VertexModelRecord } from "../src/vertex/inventory.ts"
import { validateChangedModels, type ModelRouteLookup } from "../src/vertex/modelValidation.ts"

const AUTHORITATIVE: Record<string, { publishers: string[] }> = {
  "muse-ember-1.1": { publishers: ["meta"] },
  "gpt-6.2-sol": { publishers: ["openai"] },
}

const lookup: ModelRouteLookup = async (model) => {
  const auth = AUTHORITATIVE[model.name]
  if (!auth) return { ok: false, kind: "entitlement", detail: "not in authoritative catalog" }
  if (!auth.publishers.includes(model.publisher)) {
    return { ok: false, kind: "unsupported-route", detail: "publisher mismatch" }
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