#!/usr/bin/env node
import fs from "node:fs"
import {
  syncPhase,
  type SyncPhase,
  type ActivationEvidence,
  readGithubVertexMap,
} from "../src/vertex/sync.ts"
import {
  mergeGithubOutputMaps,
  parseTofuGithubMap,
  assertExactGithubOutputMap,
} from "../src/vertex/mergeOutputs.ts"
import type { VertexGithubVariable } from "../src/vertex/env.ts"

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
  const phase = process.argv[2] as SyncPhase
  const environment = process.argv[3]
  const outputsPath = process.argv[4]
  if (!phase || !environment) {
    console.error(
      "usage: vertex-sync.ts <seed|bootstrap|runtime|activate> <env> [tofu-output.json] [evidence.json]",
    )
    process.exit(2)
  }
  if (phase === "seed") {
    await syncPhase("seed", environment, {}, ghSet, ghGet)
    return
  }
  if (!outputsPath) {
    console.error(
      "usage: vertex-sync.ts <seed|bootstrap|runtime|activate> <env> <tofu-output.json> [evidence.json]",
    )
    process.exit(2)
  }
  let map = loadTofuMap(outputsPath)
  let evidence: ActivationEvidence | undefined
  if (phase === "activate") {
    const evidencePath = process.argv[5]
    if (!evidencePath) throw new Error("activate requires evidence json path")
    evidence = JSON.parse(fs.readFileSync(evidencePath, "utf8")) as ActivationEvidence
    const fromGh = await readGithubVertexMap(environment, ghGet)
    map = { ...fromGh, ...map, DCF_DEMO_PROVIDER: "vertex" }
    assertExactGithubOutputMap(map)
  }
  await syncPhase(phase, environment, map, ghSet, ghGet, evidence)
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : String(e))
  process.exit(1)
})