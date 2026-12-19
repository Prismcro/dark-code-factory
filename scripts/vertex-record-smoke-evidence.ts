#!/usr/bin/env node
import fs from "node:fs"
import { execFileSync } from "node:child_process"

function main(): void {
  const outPath = process.argv[2]
  const environment = process.argv[3] ?? process.env.GITHUB_ENVIRONMENT ?? "dev"
  const runId = process.env.GITHUB_RUN_ID
  const ref = process.env.GITHUB_REF
  const projectId = process.env.VERTEX_PROJECT_ID?.trim()
  if (!outPath || !runId || !ref || !projectId) {
    console.error("usage: vertex-record-smoke-evidence.ts <out.json> <environment>")
    process.exit(2)
  }
  const view = JSON.parse(
    execFileSync(
      "gh",
      ["run", "view", runId, "--json", "conclusion,name,workflowName,headBranch"],
      { encoding: "utf8" },
    ),
  ) as {
    conclusion: string
    workflowName?: string
    name?: string
    headBranch: string
  }
  const workflow = view.workflowName ?? view.name ?? ""
  const evidence = {
    environment,
    projectId,
    ref,
    smokeRunId: runId,
    workflow: workflow === "vertex-smoke" ? "vertex-smoke" : workflow,
    conclusion: view.conclusion ?? "failure",
  }
  if (evidence.workflow !== "vertex-smoke") {
    console.error(`refusing evidence: workflow must be vertex-smoke (got ${evidence.workflow})`)
    process.exit(1)
  }
  fs.writeFileSync(outPath, JSON.stringify(evidence, null, 2))
}

main()