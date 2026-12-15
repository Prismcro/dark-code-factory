export type ChatMessage = { role: string; content: string }

export type CompleteRequest = {
  system: string
  messages: ChatMessage[]
  model: string
}

export type CompleteResult = { text: string; usage?: unknown }

// Unique path so re-running stub smoke against a seeded target does not collide
// with a leftover src/hello.js from an earlier demo.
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

export async function complete(req: CompleteRequest): Promise<CompleteResult> {
  const provider = (process.env.DCF_DEMO_PROVIDER ?? "stub").toLowerCase()
  switch (provider) {
    case "stub":
      if (/code reviewer/i.test(req.system)) return { text: STUB_APPROVE }
      return { text: STUB_DIFF }
    case "anthropic":
      return completeAnthropic(req)
    case "openai":
      return completeOpenAI(req)
    default:
      throw new Error(`unknown DCF_DEMO_PROVIDER: ${provider}`)
  }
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
      model: req.model || process.env.DCF_DEMO_MODEL || "claude-sonnet-4-20250514",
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
      model: req.model || process.env.DCF_DEMO_MODEL || "gpt-4.1",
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
