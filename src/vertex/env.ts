export type VertexStage = "deploy" | "smoke" | "live"

export const VERTEX_GITHUB_VARIABLES = [
  "VERTEX_PROJECT_ID",
  "VERTEX_LOCATION",
  "VERTEX_RESPONSES_BASE_URL",
  "VERTEX_WIF_PROVIDER",
  "VERTEX_INVOKE_WIF_PROVIDER",
  "VERTEX_DEPLOY_SERVICE_ACCOUNT",
  "VERTEX_INVOKE_SERVICE_ACCOUNT",
  "VERTEX_STATE_BUCKET",
  "DCF_DEMO_PROVIDER",
  "DCF_DEMO_WRITER_MODEL",
  "DCF_DEMO_REVIEWER_MODEL",
] as const

export type VertexGithubVariable = (typeof VERTEX_GITHUB_VARIABLES)[number]

const STAGE_KEYS: Record<VertexStage, readonly VertexGithubVariable[]> = {
  deploy: [
    "VERTEX_PROJECT_ID",
    "VERTEX_WIF_PROVIDER",
    "VERTEX_DEPLOY_SERVICE_ACCOUNT",
    "VERTEX_STATE_BUCKET",
    "VERTEX_INVOKE_SERVICE_ACCOUNT",
  ],
  smoke: [
    "VERTEX_PROJECT_ID",
    "VERTEX_INVOKE_WIF_PROVIDER",
    "VERTEX_INVOKE_SERVICE_ACCOUNT",
    "VERTEX_LOCATION",
    "VERTEX_RESPONSES_BASE_URL",
    "DCF_DEMO_WRITER_MODEL",
    "DCF_DEMO_REVIEWER_MODEL",
  ],
  live: [...VERTEX_GITHUB_VARIABLES],
}

export function isInvalidVertexValue(raw: string | undefined): boolean {
  if (raw === undefined) return true
  const v = raw.trim()
  return v === "" || v.toUpperCase() === "UNSET"
}

export function checkVertexEnv(
  stage: VertexStage,
  _environment: string,
  env: NodeJS.ProcessEnv,
): string[] {
  const invalid: string[] = []
  for (const key of STAGE_KEYS[stage]) {
    if (isInvalidVertexValue(env[key])) invalid.push(key)
  }
  return invalid
}

export type EnvironmentBindings = Record<
  string,
  {
    projectId: string
    deployServiceAccount: string
    invokeServiceAccount: string
    stateBucket: string
  }
>

/** Reject well-formed values that belong to a different GitHub environment. */
export function wrongEnvironmentKeys(
  environment: string,
  env: NodeJS.ProcessEnv,
  bindings: EnvironmentBindings,
): string[] {
  const expected = bindings[environment]
  if (!expected) return ["VERTEX_PROJECT_ID"]
  const wrong: string[] = []
  const pairs: [VertexGithubVariable, string][] = [
    ["VERTEX_PROJECT_ID", expected.projectId],
    ["VERTEX_DEPLOY_SERVICE_ACCOUNT", expected.deployServiceAccount],
    ["VERTEX_INVOKE_SERVICE_ACCOUNT", expected.invokeServiceAccount],
    ["VERTEX_STATE_BUCKET", expected.stateBucket],
  ]
  for (const [key, want] of pairs) {
    const got = env[key]?.trim()
    if (!got || got.toUpperCase() === "UNSET") continue
    if (got !== want) wrong.push(key)
  }
  return wrong
}

export function vertexPreflightMessage(environment: string, invalidKeys: string[]): string {
  return (
    `Vertex configuration incomplete for ${environment}: ${invalidKeys.join(", ")}. ` +
    "Run the OpenTofu output sync for that environment, then rerun this job."
  )
}