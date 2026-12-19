#!/usr/bin/env node
import { runWriterOnce } from "../src/demo/runWriter.ts"
import { createVertexCompletion } from "../src/demo/vertexProvider.ts"
import { runTargetTestsInSandbox } from "../src/demo/targetSandbox.ts"
import { loadVertexModels } from "../src/vertex/inventory.ts"
import { checkVertexEnv } from "../src/vertex/env.ts"
import { getGoogleAccessToken } from "../src/vertex/accessToken.ts"

async function main(): Promise<void> {
  const environment = process.env.GITHUB_ENVIRONMENT ?? process.env.VERTEX_ENVIRONMENT ?? "dev"
  const bad = checkVertexEnv("smoke", environment, process.env)
  if (bad.length > 0) {
    console.error(`vertex smoke configuration incomplete: ${bad.join(", ")}`)
    process.exit(1)
  }
  const projectId = process.env.VERTEX_PROJECT_ID!.trim()
  const writerModel = process.env.DCF_DEMO_WRITER_MODEL!.trim()
  const vertexComplete = createVertexCompletion(
    { environment, projectId, models: loadVertexModels().models },
    async () => getGoogleAccessToken(),
  )
  await vertexComplete({
    system: "smoke",
    messages: [{ role: "user", content: "Reply with exactly: ok" }],
    model: writerModel,
  })
  // ponytail: policy smoke already probes raw inference; here we validate apply+test with a stable diff
  const cannedWriterReply = `\`\`\`diff
diff --git a/src/smoke.js b/src/smoke.js
--- a/src/smoke.js
+++ b/src/smoke.js
@@ -1 +1 @@
-export const HELLO = 0
+export const HELLO = 1
\`\`\``
  const completeFn = async () => ({ text: cannedWriterReply })
  const body = `### In plain words
**Problem:** add a constant
**Solution:** export HELLO from src/smoke.js
**Done when:** npm test passes

Allowed paths: src/**

cmd: npm test
`
  const { mkdtempSync, mkdirSync, writeFileSync } = await import("node:fs")
  const { join } = await import("node:path")
  const { tmpdir } = await import("node:os")
  const { execFileSync } = await import("node:child_process")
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

  const result = await runWriterOnce({
    issueBody: body,
    worktree: work,
    maxRounds: 3,
    model: writerModel,
    completeFn,
    runTests: (wt, cmds) => {
      const cmd = cmds[0] ?? "npm test"
      return runTargetTestsInSandbox(wt, cmd)
    },
  })
  if (!result.ok) {
    console.error(`vertex writer smoke failed: ${result.reason}`)
    process.exit(1)
  }
  console.log(`vertex writer smoke ok (${environment}, ${writerModel})`)
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : String(e))
  process.exit(1)
})