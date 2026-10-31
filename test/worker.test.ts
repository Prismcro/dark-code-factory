import assert from "node:assert/strict"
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
  assert.equal(workerTf.includes('keep_bindings = ["secret_text"]'), true)
  assert.equal(workerTf.includes('type = "secret_text"'), false)
})

it("enables vector without rotating the database password", () => {
  const sql = readFileSync(new URL("../infra/vector.sql", import.meta.url), "utf8")
  const supabaseTf = readFileSync(new URL("../infra/supabase.tf", import.meta.url), "utf8")
  assert.equal(sql, "create extension if not exists vector with schema extensions;\n")
  assert.equal(supabaseTf.includes("random_password"), true)
  assert.equal(supabaseTf.includes("keepers"), false)
})
