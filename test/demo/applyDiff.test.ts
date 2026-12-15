import assert from "node:assert/strict"
import test from "node:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { execSync } from "node:child_process"
import { applyUnifiedDiff } from "../../src/demo/applyDiff.ts"

function tempGit(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dcf-apply-"))
  execSync("git init", { cwd: root })
  execSync('git config user.email "t@example.com"', { cwd: root })
  execSync('git config user.name "t"', { cwd: root })
  fs.mkdirSync(path.join(root, "src"), { recursive: true })
  fs.writeFileSync(path.join(root, "src", "a.js"), "export const a = 1\n")
  execSync("git add -A && git commit -m init", { cwd: root })
  return root
}

test("test_apply_rejects_outside_allowed_paths", () => {
  const root = tempGit()
  const diff = `diff --git a/infra/x b/infra/x
new file mode 100644
--- /dev/null
+++ b/infra/x
@@ -0,0 +1 @@
+secret
`
  const r = applyUnifiedDiff(root, diff, ["src/**", "test/**"])
  assert.equal(r.ok, false)
})

test("test_apply_rejects_dotdot_paths", () => {
  const root = tempGit()
  const diff = `diff --git a/src/../secrets b/src/../secrets
new file mode 100644
--- /dev/null
+++ b/src/../secrets
@@ -0,0 +1 @@
+x
`
  const r = applyUnifiedDiff(root, diff, ["src/**"])
  assert.equal(r.ok, false)
})

test("test_apply_writes_file_inside_allowed", () => {
  const root = tempGit()
  const diff = `diff --git a/src/hello.js b/src/hello.js
new file mode 100644
--- /dev/null
+++ b/src/hello.js
@@ -0,0 +1 @@
+export const hello = 1
`
  const r = applyUnifiedDiff(root, diff, ["src/**", "test/**"])
  assert.equal(r.ok, true)
  if (r.ok) {
    assert.ok(r.files.includes("src/hello.js"))
    assert.equal(
      fs.readFileSync(path.join(root, "src", "hello.js"), "utf8").trim(),
      "export const hello = 1",
    )
  }
})
