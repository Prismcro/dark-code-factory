import assert from "node:assert/strict"
import { execFileSync } from "node:child_process"
import { readFileSync } from "node:fs"
import { it } from "node:test"
import worker from "../infra/worker.js"

it("returns an empty 404", async () => {
  const response = await worker.fetch(new Request("https://factory.example/"))
  assert.equal(response.status, 404)
  assert.equal(await response.text(), "")
})

it("keeps secret bindings and does not declare one", () => {
  const workerTf = readFileSync(new URL("../infra/worker.tf", import.meta.url), "utf8")
  assert.match(workerTf, /keep_bindings\s*=\s*\[\s*"secret_text"\s*\]/)
  assert.equal(workerTf.includes('type = "secret_text"'), false)
})

it("bundles scheduled and queue handlers without enabling unfinished dispatch", async () => {
  execFileSync(process.execPath, ["--experimental-strip-types", "scripts/build-pilot-worker.ts"])
  const { default: bundled } = await import("../infra/.build/worker.js")
  assert.equal(typeof bundled.scheduled, "function")
  assert.equal(typeof bundled.queue, "function")
  await bundled.scheduled({}, {})
  assert.equal((await bundled.fetch(new Request("https://factory.example/"))).status, 404)
})

it("enables vector without rotating the database password", () => {
  const sql = readFileSync(new URL("../infra/vector.sql", import.meta.url), "utf8")
  const supabaseTf = readFileSync(new URL("../infra/supabase.tf", import.meta.url), "utf8")
  assert.equal(sql, "create extension if not exists vector with schema extensions;\n")
  assert.equal(supabaseTf.includes("random_password"), true)
  assert.equal(supabaseTf.includes("keepers"), false)
  assert.match(supabaseTf, /data "supabase_pooler" "factory"/)
  assert.match(supabaseTf, /pooler_session_url/)
  assert.match(supabaseTf, /:6543\/", ":5432\//)
  assert.match(supabaseTf, /postgres\.\$\{supabase_project\.factory\.id\}/)
  assert.equal(supabaseTf.includes("db.${supabase_project.factory.id}.supabase.co"), false)
  assert.equal(supabaseTf.includes("aws-0-"), false)
})
