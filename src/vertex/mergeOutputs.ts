import { VERTEX_GITHUB_VARIABLES, type VertexGithubVariable } from "./env.ts"

export function mergeGithubOutputMaps(
  ...maps: Record<string, string>[]
): Record<string, string> {
  const out: Record<string, string> = {}
  for (const map of maps) {
    for (const [k, v] of Object.entries(map)) {
      if (out[k] !== undefined && out[k] !== v) {
        throw new Error(`conflicting tofu output for ${k}`)
      }
      out[k] = v
    }
  }
  return out
}

export function assertExactGithubOutputMap(map: Record<string, string>): void {
  const keys = Object.keys(map).sort()
  const want = [...VERTEX_GITHUB_VARIABLES].sort()
  if (keys.length !== want.length || keys.some((k, i) => k !== want[i])) {
    const missing = want.filter((k) => !(k in map))
    const extra = keys.filter((k) => !want.includes(k as VertexGithubVariable))
    throw new Error(
      `incomplete github output map (missing: ${missing.join(", ") || "none"}; extra: ${extra.join(", ") || "none"})`,
    )
  }
}

export function parseTofuGithubMap(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== "object") throw new Error("invalid tofu output json")
  const o = raw as Record<string, unknown>
  const inner =
    (o.github_environment_variables as { value?: Record<string, string> } | undefined)?.value ??
    (o.value as Record<string, string> | undefined)
  if (!inner) throw new Error("missing github_environment_variables in tofu output")
  return inner
}

export function bindingsForEnvironment(
  environment: string,
  map: Record<string, string>,
): Record<string, { projectId: string; deployServiceAccount: string; invokeServiceAccount: string; stateBucket: string }> {
  return {
    [environment]: {
      projectId: map.VERTEX_PROJECT_ID!,
      deployServiceAccount: map.VERTEX_DEPLOY_SERVICE_ACCOUNT!,
      invokeServiceAccount: map.VERTEX_INVOKE_SERVICE_ACCOUNT!,
      stateBucket: map.VERTEX_STATE_BUCKET!,
    },
  }
}