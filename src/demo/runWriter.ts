import fs from "node:fs"
import path from "node:path"
import { parseIssueBody } from "./parseIssue.ts"
import { applyUnifiedDiff } from "./applyDiff.ts"
import { complete, resolveDemoModel, type CompleteRequest, type CompleteResult } from "./provider.ts"
import { runTargetTestsOnHost } from "./targetSandbox.ts"
import { buildWriterMessages, extractDiffs } from "./writer.ts"
import { pickTestCommand } from "./cmdAllowlist.ts"

export type RunWriterResult =
  | { ok: true; files: string[] }
  | { ok: false; reason: string }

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
  issueBody: string
  worktree: string
  maxRounds: number
  model?: string
  completeFn?: (req: CompleteRequest) => Promise<CompleteResult>
  runTests?: (worktree: string, cmds: string[]) => { ok: boolean; output: string }
}): Promise<RunWriterResult> {
  const completeFn = opts.completeFn ?? complete
  const runTests =
    opts.runTests ??
    ((worktree, cmds) => runTargetTestsOnHost(worktree, pickTestCommand(cmds)))
  const parsed = parseIssueBody(opts.issueBody)
  if (!parsed.ok) return { ok: false, reason: parsed.reason }
  const allFiles: string[] = []
  for (let round = 0; round < opts.maxRounds; round++) {
    const { system, messages } = buildWriterMessages(
      parsed,
      listTree(opts.worktree),
      opts.issueBody,
    )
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
      const applied = applyUnifiedDiff(opts.worktree, diff, parsed.allowedPaths)
      if (!applied.ok) return applied
      allFiles.push(...applied.files)
    }
    const test = runTests(opts.worktree, parsed.cmds)
    if (test.ok) return { ok: true, files: allFiles }
    if (round === opts.maxRounds - 1) {
      return { ok: false, reason: `tests failed after ${opts.maxRounds} rounds: ${test.output}` }
    }
  }
  return { ok: false, reason: "exhausted rounds" }
}
