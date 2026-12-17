export type ChatMessage = { role: string; content: string }

export type CompleteRequest = {
  system: string
  messages: ChatMessage[]
  model: string
}

export type CompleteResult = { text: string; usage?: unknown }

// Unique path so re-running stub smoke against a seeded target does not collide
// with a leftover src/hello.js from an earlier demo.
import { createVertexCompletion } from "./vertexProvider.ts"
import { loadVertexModels } from "../vertex/inventory.ts"

export type DemoModelRole = "writer" | "reviewer"

/** Cheapest current Haiku (writer default when Anthropic and no env override). */
export const DEFAULT_ANTHROPIC_WRITER_MODEL = "claude-haiku-5-5"
/** Latest Sonnet mid-tier (reviewer default when Anthropic and no env override). */
export const DEFAULT_ANTHROPIC_REVIEWER_MODEL = "claude-sonnet-5-5"
const DEFAULT_OPENAI_MODEL = "gpt-4.1"

const STUB_DIFF = `\`\`\`diff
diff --git a/src/dcf_stub.js b/src/dcf_stub.js
new file mode 100644
--- /dev/null
+++ b/src/dcf_stub.js
@@ -0,0 +1 @@
+export const dcfStub = 1
\`\`\`
`

const STUB_APPROVE = "Looks fine for the demo.\nDECISION: APPROVE\n"

function providerName(): string {
  return (process.env.DCF_DEMO_PROVIDER ?? "stub").toLowerCase()
}

/**
 * Per-role model id: DCF_DEMO_{WRITER|REVIEWER}_MODEL → DCF_DEMO_MODEL → provider default.
 * Rework uses the writer role.
 */
export function resolveDemoModel(role: DemoModelRole): string {
  const roleVar =
    role === "writer" ? process.env.DCF_DEMO_WRITER_MODEL : process.env.DCF_DEMO_REVIEWER_MODEL
  const fromRole = roleVar?.trim()
  if (fromRole) return fromRole
  const shared = process.env.DCF_DEMO_MODEL?.trim()
  if (shared) return shared
  const provider = providerName()
  switch (provider) {
    case "stub":
      return "stub"
    case "anthropic":
      return role === "writer" ? DEFAULT_ANTHROPIC_WRITER_MODEL : DEFAULT_ANTHROPIC_REVIEWER_MODEL
    case "openai":
      return DEFAULT_OPENAI_MODEL
    case "vertex": {
      const roleVar =
        role === "writer"
          ? process.env.DCF_DEMO_WRITER_MODEL
          : process.env.DCF_DEMO_REVIEWER_MODEL
      const picked = roleVar?.trim()
      if (picked) return picked
      return role === "writer" ? "muse-ember-1.1" : "gpt-6.2-sol"
    }
    default:
      throw new Error(`unknown DCF_DEMO_PROVIDER: ${provider}`)
  }
}

function requireModel(model: string): string {
  const id = model?.trim()
  if (!id) throw new Error("complete() requires an explicit model id (pass resolveDemoModel(role))")
  return id
}

export async function complete(req: CompleteRequest): Promise<CompleteResult> {
  const provider = providerName()
  switch (provider) {
    case "stub":
      if (/code reviewer/i.test(req.system)) return { text: STUB_APPROVE }
      return { text: STUB_DIFF }
    case "anthropic":
      return completeAnthropic(req)
    case "openai":
      return completeOpenAI(req)
    case "vertex":
      return completeVertex(req)
    default:
      throw new Error(`unknown DCF_DEMO_PROVIDER: ${provider}`)
  }
}

async function completeVertex(req: CompleteRequest): Promise<CompleteResult> {
  const environment = process.env.GITHUB_ENVIRONMENT ?? process.env.VERTEX_ENVIRONMENT ?? "dev"
  const projectId = process.env.VERTEX_PROJECT_ID?.trim()
  if (!projectId) {
    throw new Error(`Vertex inference requires VERTEX_PROJECT_ID (${environment})`)
  }
  const getToken = async () => {
    const { execFileSync } = await import("node:child_process")
    return execFileSync("gcloud", ["auth", "application-default", "print-access-token"], {
      encoding: "utf8",
    }).trim()
  }
  const vertexComplete = createVertexCompletion(
    { environment, projectId, models: loadVertexModels().models },
    getToken,
  )
  return vertexComplete(req)
}

async function completeAnthropic(req: CompleteRequest): Promise<CompleteResult> {
  const key = process.env.ANTHROPIC_API_KEY
  if (!key) throw new Error("ANTHROPIC_API_KEY required")
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-api-key": key,
      "anthropic-version": "2023-06-01",
    },
    body: JSON.stringify({
      model: requireModel(req.model),
      max_tokens: 8192,
      system: req.system,
      messages: req.messages.map((m) => ({
        role: m.role === "assistant" ? "assistant" : "user",
        content: m.content,
      })),
    }),
  })
  if (!res.ok) {
    throw new Error(`anthropic ${res.status}: ${await res.text()}`)
  }
  const data = (await res.json()) as {
    content?: { type: string; text?: string }[]
    usage?: unknown
  }
  const text = (data.content ?? [])
    .filter((c) => c.type === "text")
    .map((c) => c.text ?? "")
    .join("\n")
  return { text, usage: data.usage }
}

async function completeOpenAI(req: CompleteRequest): Promise<CompleteResult> {
  const key = process.env.OPENAI_API_KEY
  if (!key) throw new Error("OPENAI_API_KEY required")
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${key}`,
    },
    body: JSON.stringify({
      model: requireModel(req.model),
      messages: [
        { role: "system", content: req.system },
        ...req.messages.map((m) => ({
          role: m.role === "assistant" ? "assistant" : "user",
          content: m.content,
        })),
      ],
    }),
  })
  if (!res.ok) {
    throw new Error(`openai ${res.status}: ${await res.text()}`)
  }
  const data = (await res.json()) as {
    choices?: { message?: { content?: string } }[]
    usage?: unknown
  }
  const text = data.choices?.[0]?.message?.content ?? ""
  return { text, usage: data.usage }
}
