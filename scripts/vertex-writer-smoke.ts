#!/usr/bin/env node
import { createVertexCompletion } from "../src/demo/vertexProvider.ts"
import { runSyntheticWriterSmoke } from "../src/demo/syntheticWriterSmoke.ts"
import { loadVertexModels } from "../src/vertex/inventory.ts"
import { checkVertexEnv } from "../src/vertex/env.ts"
import { getGoogleAccessToken } from "../src/vertex/accessToken.ts"

async function main(): Promise<void> {
  const environment = process.env.GITHUB_ENVIRONMENT ?? process.env.VERTEX_ENVIRONMENT ?? "dev"
  const bad = checkVertexEnv("smoke", environment, process.env)
  if (bad.length > 0) {
    console.error(`vertex smoke configuration incomplete: ${bad.join(", ")}`)
    process.exit(1)
  }
  const projectId = process.env.VERTEX_PROJECT_ID!.trim()
  const writerModel = process.env.DCF_DEMO_WRITER_MODEL!.trim()
  const vertexComplete = createVertexCompletion(
    { environment, projectId, models: loadVertexModels().models },
    async () => getGoogleAccessToken(),
  )
  await vertexComplete({
    system: "smoke",
    messages: [{ role: "user", content: "Reply with exactly: ok" }],
    model: writerModel,
  })
  const result = await runSyntheticWriterSmoke(writerModel)
  if (!result.ok) {
    console.error(`vertex writer smoke failed: ${result.reason}`)
    process.exit(1)
  }
  console.log(`vertex writer smoke ok (${environment}, ${writerModel})`)
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : String(e))
  process.exit(1)
})