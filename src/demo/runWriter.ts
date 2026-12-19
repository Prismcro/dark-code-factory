import fs from "node:fs"
import path from "node:path"
import { applyUnifiedDiff } from "./applyDiff.ts"
import { complete, type CompleteRequest, type CompleteResult, resolveDemoModel } from "./provider.ts"
import { pickTestCommand } from "./cmdAllowlist.ts"
import { runTargetTestsOnHost } from "./targetSandbox.ts"
import { buildWriterMessages, extractDiffs, type WriterTask } from "./writer.ts"

export type RunWriterResult =
  | { ok: true; files: string[] }
  | { ok: false; reason: string }

function validateTask(task: WriterTask): RunWriterResult | null {
  if (!task.doneWhen.trim()) return { ok: false, reason: "missing Done when" }
  if (task.allowedPaths.length === 0) return { ok: false, reason: "missing Allowed paths" }
  return null
}

function listTree(root: string): string {
  const out: string[] = []
  function walk(dir: string, prefix: string) {
    for (const name of fs.readdirSync(dir)) {
      if (name === ".git" || name === "node_modules") continue
      const p = path.join(dir, name)
      const rel = prefix ? `${prefix}/${name}` : name
      const st = fs.lstatSync(p)
      if (st.isSymbolicLink()) continue
      if (st.isDirectory()) walk(p, rel)
      else out.push(rel)
    }
  }
  walk(root, "")
  return out.sort().join("\n")
}

export async function runWriterOnce(opts: {
  task: WriterTask
  worktree: string
  maxRounds: number
  model?: string
  completeFn?: (req: CompleteRequest) => Promise<CompleteResult>
  runTests?: (worktree: string, cmds: string[]) => { ok: boolean; output: string }
}): Promise<RunWriterResult> {
  const invalid = validateTask(opts.task)
  if (invalid) return invalid
  const completeFn = opts.completeFn ?? complete
  const runTests =
    opts.runTests ??
    ((worktree, cmds) => runTargetTestsOnHost(worktree, pickTestCommand(cmds)))
  const task = opts.task
  const allFiles: string[] = []
  for (let round = 0; round < opts.maxRounds; round++) {
    const { system, messages } = buildWriterMessages(task, listTree(opts.worktree))
    const { text } = await completeFn({
      system,
      messages,
      model: opts.model ?? resolveDemoModel("writer"),
    })
    const diffs = extractDiffs(text)
    if (diffs.length === 0) {
      return { ok: false, reason: "model returned no diff" }
    }
    for (const diff of diffs) {
      const applied = applyUnifiedDiff(opts.worktree, diff, task.allowedPaths)
      if (!applied.ok) return applied
      allFiles.push(...applied.files)
    }
    const test = runTests(opts.worktree, task.cmds)
    if (test.ok) return { ok: true, files: allFiles }
    if (round === opts.maxRounds - 1) {
      return { ok: false, reason: `tests failed after ${opts.maxRounds} rounds: ${test.output}` }
    }
  }
  return { ok: false, reason: "exhausted rounds" }
}