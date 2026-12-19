#!/usr/bin/env node
import fs from "node:fs"
import { syncPhase, type SyncPhase } from "../src/vertex/sync.ts"
import { parseTofuGithubMap } from "../src/vertex/mergeOutputs.ts"
import type { VertexGithubVariable } from "../src/vertex/env.ts"

const ALLOWED_PHASES: SyncPhase[] = ["seed", "bootstrap", "runtime"]

async function ghSet(envName: string, name: VertexGithubVariable, value: string): Promise<void> {
  const { execFileSync } = await import("node:child_process")
  execFileSync("gh", ["variable", "set", name, "--env", envName, "--body", value], {
    stdio: "inherit",
  })
}

async function ghGet(envName: string, name: VertexGithubVariable): Promise<string | undefined> {
  const { execFileSync } = await import("node:child_process")
  try {
    return execFileSync("gh", ["variable", "get", name, "--env", envName], {
      encoding: "utf8",
    }).trim()
  } catch {
    return undefined
  }
}

function loadTofuMap(path: string): Record<string, string> {
  return parseTofuGithubMap(JSON.parse(fs.readFileSync(path, "utf8")) as unknown)
}

async function main(): Promise<void> {
  const phaseRaw = process.argv[2]
  const environment = process.argv[3]
  const outputsPath = process.argv[4]
  if (!phaseRaw || !ALLOWED_PHASES.includes(phaseRaw as SyncPhase)) {
    console.error(`usage: vertex-sync.ts <${ALLOWED_PHASES.join("|")}> <env> [tofu-output.json]`)
    process.exit(2)
  }
  const phase = phaseRaw as SyncPhase
  if (phase === "seed") {
    await syncPhase("seed", environment, {}, ghSet, ghGet)
    return
  }
  if (!environment || !outputsPath) {
    console.error(`usage: vertex-sync.ts <${ALLOWED_PHASES.join("|")}> <env> <tofu-output.json>`)
    process.exit(2)
  }
  const map = loadTofuMap(outputsPath)
  if (phase === "bootstrap" || phase === "runtime") {
    await syncPhase(phase, environment, map, ghSet, ghGet)
    return
  }
  throw new Error(`unsupported sync phase: ${phase satisfies never}`)
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : String(e))
  process.exit(1)
})