import { execFileSync } from "node:child_process"
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { runTargetTestsInSandbox } from "./targetSandbox.ts"
import { type RunWriterResult, runWriterOnce } from "./runWriter.ts"
import type { WriterTask } from "./writer.ts"

export const SYNTHETIC_WRITER_SMOKE_TASK: WriterTask = {
  description: "Export HELLO from src/smoke.js",
  doneWhen: "npm test passes",
  allowedPaths: ["src/**"],
  cmds: ["npm test"],
}

export const CANNED_HELLO_DIFF = `\`\`\`diff
diff --git a/src/smoke.js b/src/smoke.js
--- a/src/smoke.js
+++ b/src/smoke.js
@@ -1 +1 @@
-export const HELLO = 0
+export const HELLO = 1
\`\`\``

export function createSyntheticWriterWorktree(): string {
  const work = mkdtempSync(join(tmpdir(), "dcf-vertex-smoke-"))
  mkdirSync(join(work, "src"), { recursive: true })
  writeFileSync(join(work, "src", "index.js"), "export const base = 0\n")
  // ponytail: seed smoke.js so writer patches a one-line constant change instead of fragile add-file diffs
  writeFileSync(join(work, "src", "smoke.js"), "export const HELLO = 0\n")
  writeFileSync(
    join(work, "package.json"),
    JSON.stringify({
      name: "synthetic-target",
      type: "module",
      scripts: { test: "node --test test/smoke.test.js" },
    }),
  )
  mkdirSync(join(work, "test"), { recursive: true })
  writeFileSync(
    join(work, "test", "smoke.test.js"),
    `import test from 'node:test'\nimport assert from 'node:assert/strict'\nimport { HELLO } from '../src/smoke.js'\ntest('hello', () => assert.equal(HELLO, 1))\n`,
  )
  execFileSync("git", ["init"], { cwd: work, stdio: "ignore" })
  execFileSync("git", ["config", "user.email", "smoke@dcf.local"], { cwd: work, stdio: "ignore" })
  execFileSync("git", ["config", "user.name", "smoke"], { cwd: work, stdio: "ignore" })
  execFileSync("git", ["add", "-A"], { cwd: work, stdio: "ignore" })
  execFileSync("git", ["commit", "-m", "init"], { cwd: work, stdio: "ignore" })
  return work
}

export async function runSyntheticWriterSmoke(
  model: string,
  runTests: (worktree: string, cmds: string[]) => { ok: boolean; output: string } = (wt, cmds) => {
    const cmd = cmds[0] ?? "npm test"
    return runTargetTestsInSandbox(wt, cmd)
  },
  completeFn: () => Promise<{ text: string }> = async () => ({ text: CANNED_HELLO_DIFF }),
): Promise<RunWriterResult> {
  const work = createSyntheticWriterWorktree()
  try {
    return await runWriterOnce({
      task: SYNTHETIC_WRITER_SMOKE_TASK,
      worktree: work,
      maxRounds: 3,
      model,
      completeFn,
      runTests,
    })
  } finally {
    rmSync(work, { recursive: true, force: true })
  }
}