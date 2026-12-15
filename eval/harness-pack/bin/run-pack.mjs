import { readdirSync, readFileSync, existsSync } from "node:fs"
import { join, dirname } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { spawnSync } from "node:child_process"

const root = join(dirname(fileURLToPath(import.meta.url)), "..")
const repoRoot = join(root, "../..")
const tasksDir = join(root, "tasks")

async function loadTs(rel) {
  const href = pathToFileURL(join(repoRoot, rel)).href
  return import(href)
}

const { readTaskMeta } = await loadTs("src/harness-pack/task.ts")
const { runStubAgent } = await loadTs("src/harness-pack/stub-agent.ts")
const { evaluateTaskExpectation } = await loadTs("src/harness-pack/expect.ts")
const { aggregateSplit, compareToBaseline } = await loadTs("src/harness-pack/score.ts")

const baseline = JSON.parse(readFileSync(join(root, "baseline.json"), "utf8"))
const taskIds = readdirSync(tasksDir).filter((name) =>
  existsSync(join(tasksDir, name, "task.toml")),
)

const results = []
const expectationFailures = []

for (const taskId of taskIds) {
  const taskDir = join(tasksDir, taskId)
  const meta = readTaskMeta(taskDir)
  runStubAgent(taskDir, meta.expect)
  const verify = spawnSync(process.execPath, [join(taskDir, "tests/verify.mjs")], {
    cwd: taskDir,
    encoding: "utf8",
  })
  const resolved = verify.status === 0
  const regression = false
  if (evaluateTaskExpectation(meta.expect, resolved) === "fail") {
    expectationFailures.push(taskId)
  }
  if (meta.expect === "pass") {
    results.push({ taskId, split: meta.split, resolved, regression })
  }
}

const holdoutScored = results.filter((r) => r.split === "holdout")
const current = {
  train: aggregateSplit(results, "train"),
  holdout: aggregateSplit(results, "holdout"),
}
const gate = compareToBaseline(current, baseline, {
  holdoutScoredCount: holdoutScored.length,
})
const summary = { current, gate, expectationFailures, scoredTasks: results.length }

console.log(JSON.stringify(summary, null, 2))

if (expectationFailures.length > 0 || !gate.ok) {
  process.exit(1)
}
