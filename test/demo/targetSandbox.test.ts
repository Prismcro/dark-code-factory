import assert from "node:assert/strict"
import test from "node:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { createTargetSandbox } from "../../src/demo/targetSandbox.ts"

test("targetSandbox_refusesSymlink", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dcf-sbx-"))
  fs.writeFileSync(path.join(root, "secret.txt"), "x")
  fs.symlinkSync("/etc/passwd", path.join(root, "evil-link"))
  const run = createTargetSandbox((_d, _c) => ({ ok: true, output: "" }))
  const r = run(root, "true")
  assert.equal(r.ok, false)
  assert.match(r.output, /symlink/)
})

test("targetSandbox_usesInjectedRunner", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dcf-sbx2-"))
  fs.writeFileSync(path.join(root, "ok.txt"), "1")
  let sawStage = false
  const run = createTargetSandbox((stage, cmd) => {
    sawStage = fs.existsSync(path.join(stage, "ok.txt"))
    assert.equal(cmd, "npm test")
    return { ok: true, output: "ok" }
  })
  const r = run(root, "npm test")
  assert.equal(r.ok, true)
  assert.equal(sawStage, true)
})