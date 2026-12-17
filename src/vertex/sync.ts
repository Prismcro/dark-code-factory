import type { VertexGithubVariable } from "./env.ts"
import { VERTEX_GITHUB_VARIABLES } from "./env.ts"
import { validateOutputsForEnvironment } from "./expectedOutputs.ts"
import { assertExactGithubOutputMap } from "./mergeOutputs.ts"
import { isTrustedRef } from "./trustedRef.ts"
import { assertSmokeRunEvidence, type SmokeRunEvidence } from "./smokeEvidence.ts"

export type SyncPhase = "seed" | "bootstrap" | "runtime" | "activate"

export type GhVariableWriter = (
  environment: string,
  name: VertexGithubVariable,
  value: string,
) => Promise<void>

export type GhVariableReader = (
  environment: string,
  name: VertexGithubVariable,
) => Promise<string | undefined>

export type ActivationEvidence = SmokeRunEvidence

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
  activate: Record<string, string>
} {
  const bootstrap: Record<string, string> = {}
  const runtime: Record<string, string> = {}
  const activate: Record<string, string> = {}
  for (const [k, v] of Object.entries(map)) {
    if (!(VERTEX_GITHUB_VARIABLES as readonly string[]).includes(k)) {
      throw new Error(`unexpected github output key: ${k}`)
    }
    if (BOOTSTRAP_KEYS.includes(k as VertexGithubVariable)) bootstrap[k] = v
    else if (k === "DCF_DEMO_PROVIDER") activate[k] = v
    else if (RUNTIME_KEYS.includes(k as VertexGithubVariable)) runtime[k] = v
  }
  return { bootstrap, runtime, activate }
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
  evidence?: ActivationEvidence,
): Promise<void> {
  const { bootstrap, runtime, activate } = partitionGithubOutputs(outputs)
  if (phase === "seed") {
    for (const key of VERTEX_GITHUB_VARIABLES) {
      const cur = await reader(environment, key)
      if (cur === undefined) await writer(environment, key, PLACEHOLDER)
    }
    return
  }
  if (phase === "bootstrap") {
    const provider = await reader(environment, "DCF_DEMO_PROVIDER")
    if (provider?.trim() === "vertex") {
      throw new Error("bootstrap sync refused while DCF_DEMO_PROVIDER is vertex; deactivate first")
    }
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
  if (!evidence) throw new Error("activate requires smoke evidence")
  assertSmokeRunEvidence(evidence)
  if (!isTrustedRef(evidence.ref.trim())) {
    throw new Error("activate refused: ref is not in trusted_ref_prefixes")
  }
  if (evidence.environment !== environment) {
    throw new Error("activate evidence environment mismatch")
  }
  if (outputs.VERTEX_PROJECT_ID !== evidence.projectId) {
    throw new Error("activate evidence project mismatch")
  }
  assertExactGithubOutputMap(outputs)
  const envMismatch = validateOutputsForEnvironment(environment, outputs)
  if (envMismatch.length > 0) {
    throw new Error(`activate refused: output map does not match environment config (${envMismatch.join(", ")})`)
  }
  const currentProvider = await reader(environment, "DCF_DEMO_PROVIDER")
  if (currentProvider?.trim() === "vertex") {
    throw new Error("activate refused: provider already active; runtime sync first")
  }
  for (const key of [...BOOTSTRAP_KEYS, ...RUNTIME_KEYS]) {
    const want = outputs[key]
    const got = await reader(environment, key)
    if (got?.trim() !== want) {
      throw new Error(`activate readback failed for ${key}`)
    }
  }
  for (const [k, v] of Object.entries(activate)) {
    await writer(environment, k as VertexGithubVariable, v)
  }
  const published = await reader(environment, "DCF_DEMO_PROVIDER")
  if (published?.trim() !== "vertex") {
    throw new Error("activate provider readback failed")
  }
}