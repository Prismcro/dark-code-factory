#!/usr/bin/env node
import {
  checkVertexEnv,
  vertexPreflightMessage,
  wrongEnvironmentKeys,
  type VertexStage,
  type EnvironmentBindings,
} from "../src/vertex/env.ts"
import { loadVertexEnvironments } from "../src/vertex/inventory.ts"

function parseArgs(argv: string[]): { stage: VertexStage; environment: string } {
  let stage: VertexStage = "deploy"
  let environment = process.env.GITHUB_ENVIRONMENT ?? process.env.VERTEX_ENVIRONMENT ?? "dev"
  for (let i = 2; i < argv.length; i++) {
    if (argv[i] === "--stage" && argv[i + 1]) stage = argv[++i] as VertexStage
    if (argv[i] === "--environment" && argv[i + 1]) environment = argv[++i]!
  }
  return { stage, environment }
}

function loadBindings(): EnvironmentBindings {
  const raw = process.env.VERTEX_ENVIRONMENT_BINDINGS_JSON
  if (!raw?.trim()) return {}
  return JSON.parse(raw) as EnvironmentBindings
}

function annotateError(message: string): void {
  const line = message.replace(/\r?\n/g, "%0A")
  console.log(`::error title=Vertex configuration::${line}`)
}

const { stage, environment } = parseArgs(process.argv)
const env = process.env
  const bindings = loadBindings()
  const invalid = [
    ...checkVertexEnv(stage, environment, env),
    ...(Object.keys(bindings).length > 0
      ? wrongEnvironmentKeys(environment, env, bindings)
      : []),
  ]
if (invalid.length > 0) {
  const unique = [...new Set(invalid)]
  const msg = vertexPreflightMessage(environment, unique)
  annotateError(msg)
  console.error(msg)
  process.exit(1)
}
loadVertexEnvironments()
console.log(`vertex preflight ok (${stage}, ${environment})`)