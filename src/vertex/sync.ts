import type { VertexGithubVariable } from "./env.ts"
import { VERTEX_GITHUB_VARIABLES } from "./env.ts"

export type SyncPhase = "seed" | "bootstrap" | "runtime"

export type GhVariableWriter = (
  environment: string,
  name: VertexGithubVariable,
  value: string,
) => Promise<void>

export type GhVariableReader = (
  environment: string,
  name: VertexGithubVariable,
) => Promise<string | undefined>

const BOOTSTRAP_KEYS: VertexGithubVariable[] = [
  "VERTEX_PROJECT_ID",
  "VERTEX_WIF_PROVIDER",
  "VERTEX_INVOKE_WIF_PROVIDER",
  "VERTEX_DEPLOY_SERVICE_ACCOUNT",
  "VERTEX_INVOKE_SERVICE_ACCOUNT",
  "VERTEX_STATE_BUCKET",
]

const RUNTIME_KEYS: VertexGithubVariable[] = [
  "VERTEX_LOCATION",
  "VERTEX_RESPONSES_BASE_URL",
  "VERTEX_INVOKE_SERVICE_ACCOUNT",
  "DCF_DEMO_WRITER_MODEL",
  "DCF_DEMO_REVIEWER_MODEL",
]

const PLACEHOLDER = "UNSET"

export function partitionGithubOutputs(map: Record<string, string>): {
  bootstrap: Record<string, string>
  runtime: Record<string, string>
} {
  const bootstrap: Record<string, string> = {}
  const runtime: Record<string, string> = {}
  for (const [k, v] of Object.entries(map)) {
    if (!(VERTEX_GITHUB_VARIABLES as readonly string[]).includes(k)) {
      throw new Error(`unexpected github output key: ${k}`)
    }
    if (BOOTSTRAP_KEYS.includes(k as VertexGithubVariable)) bootstrap[k] = v
    else if (RUNTIME_KEYS.includes(k as VertexGithubVariable)) runtime[k] = v
    else throw new Error(`unexpected github output key: ${k}`)
  }
  return { bootstrap, runtime }
}

export async function readGithubVertexMap(
  environment: string,
  reader: GhVariableReader,
): Promise<Record<string, string>> {
  const map: Record<string, string> = {}
  for (const key of VERTEX_GITHUB_VARIABLES) {
    const v = await reader(environment, key)
    if (v !== undefined) map[key] = v
  }
  return map
}

export async function syncPhase(
  phase: SyncPhase,
  environment: string,
  outputs: Record<string, string>,
  writer: GhVariableWriter,
  reader: GhVariableReader,
): Promise<void> {
  const { bootstrap, runtime } = partitionGithubOutputs(outputs)
  if (phase === "seed") {
    for (const key of VERTEX_GITHUB_VARIABLES) {
      const cur = await reader(environment, key)
      if (cur === undefined) await writer(environment, key, PLACEHOLDER)
    }
    return
  }
  if (phase === "bootstrap") {
    for (const [k, v] of Object.entries(bootstrap)) {
      await writer(environment, k as VertexGithubVariable, v)
    }
    return
  }
  if (phase === "runtime") {
    for (const [k, v] of Object.entries(runtime)) {
      await writer(environment, k as VertexGithubVariable, v)
    }
    return
  }
  const _exhaustive: never = phase
  throw new Error(`unknown sync phase: ${String(_exhaustive)}`)
}