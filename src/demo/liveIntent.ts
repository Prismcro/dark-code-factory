export type HarnessLiveMode = "offline" | "live-dev" | "live-prod"

export function resolveHarnessLiveMode(env: NodeJS.ProcessEnv = process.env): HarnessLiveMode {
  if (env.GITHUB_EVENT_NAME === "issues") return "live-dev"
  if (env.GITHUB_EVENT_NAME === "workflow_dispatch") {
    const selected = env.VERTEX_ENVIRONMENT ?? env.INPUT_ENVIRONMENT ?? env.GITHUB_ENVIRONMENT
    if (selected === "prod") return "live-prod"
    if (selected === "dev") return "live-dev"
  }
  return "offline"
}

export function assertLiveVertexReady(
  mode: HarnessLiveMode,
  invalidKeys: string[],
  environment: string,
): void {
  if (mode === "offline") return
  if (invalidKeys.length > 0) {
    throw new Error(
      `Live Vertex run blocked for ${environment}: ${invalidKeys.join(", ")}. Sync OpenTofu outputs.`,
    )
  }
  const provider = process.env.DCF_DEMO_PROVIDER?.trim().toLowerCase()
  if (!provider || provider === "unset" || provider === "stub") {
    throw new Error(
      `Live Vertex run blocked for ${environment}: DCF_DEMO_PROVIDER is not active (got ${provider ?? "empty"}).`,
    )
  }
  if (provider !== "vertex") {
    throw new Error(`Live Vertex run blocked for ${environment}: DCF_DEMO_PROVIDER must be vertex.`)
  }
}

export function factoryRepoGuard(factory: string, target: string): void {
  if (factory.toLowerCase() === target.toLowerCase()) {
    throw new Error("Demo harness refused: target repo must not be the factory repository.")
  }
}