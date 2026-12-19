import type { CompleteRequest, CompleteResult } from "./provider.ts"
import {
  modelByName,
  responsesUrl,
  type VertexInferenceApi,
  type VertexModelRecord,
} from "../vertex/inventory.ts"

export type VertexCompletionConfig = {
  environment: string
  projectId: string
  models: VertexModelRecord[]
  fetchImpl?: typeof fetch
}

function extractResponsesText(data: unknown): string {
  if (!data || typeof data !== "object") return ""
  const o = data as Record<string, unknown>
  if (typeof o.output_text === "string") return o.output_text
  const output = o.output
  if (!Array.isArray(output)) return ""
  const parts: string[] = []
  for (const item of output) {
    if (!item || typeof item !== "object") continue
    const content = (item as { content?: unknown }).content
    if (!Array.isArray(content)) continue
    for (const c of content) {
      if (c && typeof c === "object" && (c as { type?: string }).type === "output_text") {
        const text = (c as { text?: string }).text
        if (text) parts.push(text)
      }
    }
  }
  return parts.join("\n")
}

function inferenceApi(model: VertexModelRecord): VertexInferenceApi {
  return model.inference_api ?? "responses"
}

function extractGenerateContentText(data: unknown): string {
  if (!data || typeof data !== "object") return ""
  const candidates = (data as { candidates?: unknown }).candidates
  if (!Array.isArray(candidates) || !candidates[0]) return ""
  const content = (candidates[0] as { content?: { parts?: unknown } }).content
  const parts = content?.parts
  if (!Array.isArray(parts)) return ""
  return parts
    .map((p) =>
      p && typeof p === "object" && typeof (p as { text?: string }).text === "string"
        ? (p as { text: string }).text
        : "",
    )
    .filter(Boolean)
    .join("\n")
}

export function createVertexCompletion(
  config: VertexCompletionConfig,
  getAccessToken: () => Promise<string>,
): (req: CompleteRequest) => Promise<CompleteResult> {
  const fetchFn = config.fetchImpl ?? fetch
  return async (req: CompleteRequest): Promise<CompleteResult> => {
    const modelId = req.model?.trim()
    if (!modelId) {
      throw new Error(`Vertex inference requires model (${config.environment})`)
    }
    try {
    const model = modelByName(config.models, modelId)
    if (!model) {
      throw new Error(`Vertex unknown model ${modelId} (${config.environment})`)
    }
    const url = responsesUrl(model, config.projectId)
    if (
      !url.startsWith("https://aiplatform.googleapis.com/") ||
      !url.includes(`/projects/${config.projectId}/`) ||
      url.includes("..")
    ) {
      throw new Error(`Vertex invalid responses URL for ${modelId} (${config.environment})`)
    }
    const token = await getAccessToken()
    const api = inferenceApi(model)
    const body =
      api === "generateContent"
        ? JSON.stringify({
            systemInstruction: { parts: [{ text: req.system }] },
            contents: req.messages.map((m) => ({
              role: m.role === "assistant" ? "model" : "user",
              parts: [{ text: m.content }],
            })),
          })
        : JSON.stringify({
            model: modelId,
            store: false,
            input: [
              { role: "system", content: req.system },
              ...req.messages.map((m) => ({
                role: m.role === "assistant" ? "assistant" : "user",
                content: m.content,
              })),
            ],
          })
    const res = await fetchFn(url, {
      method: "POST",
      redirect: "manual",
      signal: AbortSignal.timeout(120_000),
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
      },
      body,
    })
    if (res.status >= 300 && res.status < 400) {
      throw new Error(
        `Vertex redirect refused for ${modelId} (${config.environment})`,
      )
    }
    if (!res.ok) {
      throw new Error(
        `Vertex ${modelId} failed with HTTP ${res.status} (${config.environment})`,
      )
    }
    const data = (await res.json()) as unknown
    const text =
      api === "generateContent" ? extractGenerateContentText(data) : extractResponsesText(data)
    if (!text.trim()) {
      throw new Error(`Vertex ${modelId} returned empty output (${config.environment})`)
    }
    return { text, usage: (data as { usage?: unknown })?.usage }
    } catch (e) {
      if (e instanceof Error && e.message.startsWith("Vertex ")) throw e
      throw new Error(`Vertex ${modelId} request failed (${config.environment})`)
    }
  }
}