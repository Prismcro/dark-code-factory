import assert from "node:assert/strict"
import test from "node:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { execSync } from "node:child_process"
import { runWriterOnce } from "../../src/demo/runWriter.ts"

function tempGit(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dcf-writer-"))
  execSync("git init", { cwd: root })
  execSync('git config user.email "t@example.com"', { cwd: root })
  execSync('git config user.name "t"', { cwd: root })
  fs.mkdirSync(path.join(root, "src"), { recursive: true })
  fs.writeFileSync(path.join(root, "src", "a.js"), "export const a = 1\n")
  fs.writeFileSync(
    path.join(root, "package.json"),
    JSON.stringify({ name: "t", type: "module", scripts: { test: "node -e \"process.exit(0)\"" } }),
  )
  execSync("git add -A && git commit -m init", { cwd: root })
  return root
}

test("runWriterOnce_applies_stub_diff_inside_allowed", async () => {
  process.env.DCF_DEMO_PROVIDER = "stub"
  const root = tempGit()
  const body = `### In plain words
**Problem:** x
**Solution:** y
**Done when:** tests pass

Allowed paths: src/**, test/**

cmd: npm test
`
  const r = await runWriterOnce({ issueBody: body, worktree: root, maxRounds: 3 })
  assert.equal(r.ok, true)
  assert.ok(fs.existsSync(path.join(root, "src", "dcf_stub.js")))
})

test("runWriterOnce_managed_usesInjectedDeps", async () => {
  const root = tempGit()
  const body = `### In plain words
**Problem:** x
**Solution:** y
**Done when:** tests pass

Allowed paths: src/**

cmd: npm test
`
  let completeCalls = 0
  let testCalls = 0
  const r = await runWriterOnce({
    issueBody: body,
    worktree: root,
    maxRounds: 1,
    completeFn: async () => {
      completeCalls++
      return {
        text: "```diff\n--- /dev/null\n+++ b/src/injected.js\n@@ -0,0 +1 @@\n+export const x = 1\n```",
      }
    },
    runTests: () => {
      testCalls++
      return { ok: true, output: "" }
    },
  })
  assert.equal(r.ok, true)
  assert.equal(completeCalls, 1)
  assert.equal(testCalls, 1)
})