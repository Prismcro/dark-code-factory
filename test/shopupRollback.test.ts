import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { readFileSync, readdirSync } from "node:fs"
import { join } from "node:path"
import test from "node:test"
import { parse as parseYaml } from "yaml"
import {
  CANNED_HELLO_DIFF,
  runSyntheticWriterSmoke,
} from "../src/demo/syntheticWriterSmoke.ts"
import { buildWriterMessages, type WriterTask } from "../src/demo/writer.ts"
import { runWriterOnce } from "../src/demo/runWriter.ts"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { execSync } from "node:child_process"

const repoRoot = join(import.meta.dirname, "..")

function readText(rel: string): string {
  return readFileSync(join(repoRoot, rel), "utf8")
}

test("workflows_have_no_issue_demo_triggers", () => {
  const dir = join(repoRoot, ".github/workflows")
  for (const name of readdirSync(dir)) {
    if (!name.endsWith(".yml") && !name.endsWith(".yaml")) continue
    const doc = parseYaml(readFileSync(join(dir, name), "utf8")) as Record<string, unknown>
    const on = doc.on as Record<string, unknown> | undefined
    assert.ok(!on?.issues, `${name} must not use issues trigger`)
    const dispatch = on?.workflow_dispatch as { inputs?: Record<string, unknown> } | undefined
    assert.ok(!dispatch?.inputs?.issue_number, `${name} must not accept issue_number`)
    const raw = readFileSync(join(dir, name), "utf8")
    assert.ok(!raw.includes("issues: write"), `${name} must not request issues: write`)
    assert.ok(!raw.includes("demo-harness.ts"), `${name} must not call demo-harness`)
    assert.ok(!raw.includes("demo-ready-for-agent"), `${name} must not reference demo-ready-for-agent`)
  }
})

test("package_json_has_no_demo_harness_script", () => {
  const pkg = JSON.parse(readText("package.json")) as { scripts?: Record<string, string> }
  assert.ok(!pkg.scripts?.["demo:harness"], "demo:harness script must be removed")
})

test("retained_ci_and_smoke_workflows_still_present", () => {
  const demoCi = readText(".github/workflows/demo-ci.yml")
  assert.match(demoCi, /npm test/)
  assert.match(demoCi, /vertex-validate-models/)
  assert.match(readText(".github/workflows/harness-pack.yml"), /npm run harness-pack/)
  assert.match(readText(".github/workflows/vertex-smoke.yml"), /vertex-writer-smoke/)
})

test("buildWriterMessages_includes_task_and_acceptance", () => {
  const task: WriterTask = {
    description: "Add greeting export",
    doneWhen: "npm test passes",
    allowedPaths: ["src/**"],
    cmds: ["npm test"],
  }
  const { messages } = buildWriterMessages(task, "src/a.js")
  const content = messages[0]!.content
  assert.match(content, /Add greeting export/)
  assert.match(content, /npm test passes/)
})

test("runWriterOnce_rejects_out_of_scope_diff_before_tests", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "dcf-writer-scope-"))
  execSync("git init", { cwd: root })
  execSync('git config user.email "t@example.com"', { cwd: root })
  execSync('git config user.name "t"', { cwd: root })
  fs.mkdirSync(path.join(root, "src"), { recursive: true })
  fs.writeFileSync(path.join(root, "src", "a.js"), "export const a = 1\n")
  execSync("git add -A && git commit -m init", { cwd: root })
  let testCalls = 0
  const r = await runWriterOnce({
    task: {
      description: "touch src only",
      doneWhen: "ok",
      allowedPaths: ["src/**"],
      cmds: ["npm test"],
    },
    worktree: root,
    maxRounds: 1,
    completeFn: async () => ({
      text: "```diff\n--- /dev/null\n+++ b/outside.js\n@@ -0,0 +1 @@\n+export const x = 1\n```",
    }),
    runTests: () => {
      testCalls++
      return { ok: true, output: "" }
    },
  })
  assert.equal(r.ok, false)
  assert.equal(testCalls, 0)
})

test("runSyntheticWriterSmoke_applies_patch_and_runs_cmds", async () => {
  let seenCmds: string[] = []
  const result = await runSyntheticWriterSmoke(
    "stub",
    (worktree, cmds) => {
      seenCmds = cmds
      const hello = readFileSync(path.join(worktree, "src", "smoke.js"), "utf8")
      assert.match(hello, /HELLO = 1/)
      return { ok: true, output: "" }
    },
    async () => ({ text: CANNED_HELLO_DIFF }),
  )
  assert.equal(result.ok, true)
  assert.deepEqual(seenCmds, ["npm test"])
})

test("runSyntheticWriterSmoke_fails_when_runner_fails", async () => {
  const result = await runSyntheticWriterSmoke(
    "stub",
    () => ({ ok: false, output: "sandbox failed" }),
    async () => ({ text: CANNED_HELLO_DIFF }),
  )
  assert.equal(result.ok, false)
})

test("vertex_cli_rejects_retired_activate_and_live", () => {
  const sync = spawnSync(
    "node",
    ["--experimental-strip-types", "scripts/vertex-sync.ts", "activate", "dev"],
    { cwd: repoRoot, encoding: "utf8" },
  )
  assert.equal(sync.status, 2)
  assert.match(sync.stderr, /usage:/i)
  const live = spawnSync(
    "node",
    [
      "--experimental-strip-types",
      "scripts/vertex-preflight.ts",
      "--stage",
      "live",
      "--environment",
      "dev",
    ],
    { cwd: repoRoot, encoding: "utf8" },
  )
  assert.equal(live.status, 2)
  assert.match(live.stderr, /unknown vertex stage|usage:/i)
})

test("active_guidance_is_shopup_only", () => {
  const agents = readText("AGENTS.md")
  assert.match(agents, /ShopUp only/)
  assert.match(agents, /reports\/shopup-first-build-gap-analysis\.md/)
  const tracker = readText("docs/agents/issue-tracker.md")
  assert.match(tracker, /board.*103|103/)
  assert.match(tracker, /Triage: ready-for-agent/)
  assert.match(tracker, /Ready to Build/)
  assert.doesNotMatch(tracker, /gh issue list/)
  const triage = readText("docs/agents/triage-labels.md")
  assert.match(triage, /Triage: ready-for-agent/)
  assert.match(triage, /Ready to Build/)
  const readme = readText("README.md")
  assert.match(readme, /reports\/shopup-first-build-gap-analysis\.md/)
  const demo = readText("docs/demo-target.md")
  assert.match(demo, /reports\/shopup-first-build-gap-analysis\.md/)
  assert.match(readText("reports/shopup-first-build-gap-analysis.md"), /Milestone/)
})

test("vertex_wif_trust_separates_deploy_and_invoke", () => {
  const bootstrap = readText("infra/vertex/bootstrap/main.tf")
  const deployBlock = bootstrap.slice(
    bootstrap.indexOf('resource "google_iam_workload_identity_pool_provider" "github_deploy"'),
    bootstrap.indexOf('resource "google_iam_workload_identity_pool_provider" "github_invoke"'),
  )
  const invokeBlock = bootstrap.slice(
    bootstrap.indexOf('resource "google_iam_workload_identity_pool_provider" "github_invoke"'),
    bootstrap.indexOf("resource \"google_service_account_iam_member\" \"deploy_wif\""),
  )
  assert.ok(
    deployBlock.includes(
      "attribute.workflow_ref.startsWith('${local.deploy_workflow_prefix}')",
    ),
    "deploy provider must scope workflow_ref to deploy prefix",
  )
  assert.ok(
    invokeBlock.includes("${local.invoke_workflow_condition}"),
    "invoke provider must use invoke workflow condition local",
  )
  assert.ok(bootstrap.includes("workflows/vertex-deploy.yml@"), "deploy workflow prefix")
  assert.ok(bootstrap.includes("workflows/vertex-smoke.yml@"), "invoke workflow prefix")
  assert.doesNotMatch(bootstrap, /demo-ready-for-agent/)
  assert.doesNotMatch(deployBlock, /vertex-smoke\.yml@/)
  assert.doesNotMatch(invokeBlock, /vertex-deploy\.yml@/)
  assert.match(deployBlock, /repo_env_condition/)
  assert.match(invokeBlock, /repo_env_condition/)
  assert.match(deployBlock, /ref_condition/)
  assert.match(invokeBlock, /ref_condition/)
})