#!/usr/bin/env node
import { loadVertexModels, modelByName, responsesUrl } from "../src/vertex/inventory.ts"
import { checkVertexEnv } from "../src/vertex/env.ts"
import { createVertexCompletion } from "../src/demo/vertexProvider.ts"
import { isPolicyDenialEvidence } from "../src/vertex/modelValidation.ts"
import { getGoogleAccessToken } from "../src/vertex/accessToken.ts"

function orgPolicyProbeEnabled(): boolean {
  return process.env.VERTEX_ENABLE_MODEL_ORG_POLICY?.trim().toLowerCase() === "true"
}

const TRANSIENT_PROBE_STATUSES = new Set([429, 502, 503])

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function probeOnce(
  complete: ReturnType<typeof createVertexCompletion>,
  model: string,
): Promise<{ status: number; body: string }> {
  try {
    await complete({
      system: "You are a test probe. Reply with the single character x.",
      messages: [{ role: "user", content: "probe" }],
      model,
    })
    return { status: 200, body: "" }
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    const m = msg.match(/HTTP (\d+)/)
    return { status: m ? Number(m[1]) : 500, body: msg }
  }
}

async function probe(
  complete: ReturnType<typeof createVertexCompletion>,
  model: string,
): Promise<{ status: number; body: string }> {
  // ponytail: fixed 5× backoff; upgrade path: jitter + Retry-After header parsing
  let last = { status: 500, body: "" }
  for (let attempt = 0; attempt < 5; attempt++) {
    last = await probeOnce(complete, model)
    if (last.status === 200 || !TRANSIENT_PROBE_STATUSES.has(last.status)) {
      return last
    }
    const waitMs = 3000 * (attempt + 1)
    console.log(`allowlisted model ${model} HTTP ${last.status}; retry in ${waitMs}ms`)
    await sleep(waitMs)
  }
  return last
}

async function main(): Promise<void> {
  const environment = process.env.GITHUB_ENVIRONMENT ?? process.env.VERTEX_ENVIRONMENT ?? "dev"
  const bad = checkVertexEnv("smoke", environment, process.env)
  if (bad.length > 0) {
    console.error(`vertex policy smoke configuration incomplete: ${bad.join(", ")}`)
    process.exit(1)
  }
  const projectId = process.env.VERTEX_PROJECT_ID!.trim()
  const writer = process.env.DCF_DEMO_WRITER_MODEL!.trim()
  const reviewer = process.env.DCF_DEMO_REVIEWER_MODEL!.trim()
  const models = loadVertexModels().models
  const complete = createVertexCompletion(
    { environment, projectId, models },
    async () => getGoogleAccessToken(),
  )

  for (const model of [writer, reviewer]) {
    const res = await probe(complete, model)
    if (res.status !== 200) {
      console.error(`allowlisted model ${model} failed (status ${res.status})`)
      process.exit(1)
    }
  }

  if (orgPolicyProbeEnabled()) {
    const routeModel = modelByName(models, writer)!
    const token = getGoogleAccessToken()
    const routeUrl = responsesUrl(routeModel, projectId)
    const disallowedRes = await fetch(routeUrl, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(120_000),
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body: JSON.stringify({
        model: "publishers/google/models/gemini-2.0-flash",
        store: false,
        input: [{ role: "user", content: "probe" }],
      }),
    })
    const disallowedBody = await disallowedRes.text()
    const policyEvidence =
      isPolicyDenialEvidence(disallowedRes.status, disallowedBody, "marketplace entitlement") ||
      (disallowedRes.status === 403 && !disallowedBody.toLowerCase().includes("entitlement"))
    if (!policyEvidence && disallowedRes.status !== 400 && disallowedRes.status !== 404) {
      console.error(
        `disallowed model probe expected policy or routing denial (got HTTP ${disallowedRes.status})`,
      )
      process.exit(1)
    }
    if (disallowedRes.ok) {
      console.error("disallowed model probe unexpectedly succeeded")
      process.exit(1)
    }
  } else {
    console.log(
      `vertex policy smoke: skipping disallowed-model probe (VERTEX_ENABLE_MODEL_ORG_POLICY not true; personal/solo GCP)`,
    )
  }
  console.log(`vertex policy smoke ok (${environment})`)
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : String(e))
  process.exit(1)
})