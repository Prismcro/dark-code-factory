import assert from "node:assert/strict"
import test from "node:test"
import { createVertexCompletion } from "../../src/demo/vertexProvider.ts"
import { loadVertexModels } from "../../src/vertex/inventory.ts"

const models = loadVertexModels().models

test("vertexProvider_unknownModel_noFetch", async () => {
  let called = false
  const complete = createVertexCompletion(
    {
      environment: "dev",
      projectId: "p",
      models,
      fetchImpl: async () => {
        called = true
        return new Response("{}")
      },
    },
    async () => "token",
  )
  await assert.rejects(
    () => complete({ system: "s", messages: [], model: "nope" }),
    /unknown model nope/,
  )
  assert.equal(called, false)
})

test("vertexProvider_responsesText_andExactUrl", async () => {
  let seenUrl = ""
  const complete = createVertexCompletion(
    {
      environment: "dev",
      projectId: "proj-x",
      models,
      fetchImpl: async (url, init) => {
        seenUrl = String(url)
        const body = JSON.parse(String(init?.body))
        assert.equal(body.model, "muse-ember-1.1")
        assert.equal(body.store, false)
        return new Response(
          JSON.stringify({
            output: [{ content: [{ type: "output_text", text: "hello" }] }],
          }),
          { status: 200 },
        )
      },
    },
    async () => "tok",
  )
  const r = await complete({
    system: "writer",
    messages: [{ role: "user", content: "hi" }],
    model: "muse-ember-1.1",
  })
  assert.equal(r.text, "hello")
  assert.match(seenUrl, /proj-x/)
  assert.match(seenUrl, /publishers\/meta/)
})

test("vertexProvider_generateContent_gemini", async () => {
  let seenUrl = ""
  const complete = createVertexCompletion(
    {
      environment: "dev",
      projectId: "proj-x",
      models,
      fetchImpl: async (url, init) => {
        seenUrl = String(url)
        const body = JSON.parse(String(init?.body))
        assert.ok(body.systemInstruction)
        assert.equal(body.contents[0].role, "user")
        return new Response(
          JSON.stringify({
            candidates: [{ content: { parts: [{ text: "review ok" }] } }],
          }),
          { status: 200 },
        )
      },
    },
    async () => "tok",
  )
  const r = await complete({
    system: "reviewer",
    messages: [{ role: "user", content: "diff" }],
    model: "gemini-3.7-flash",
  })
  assert.equal(r.text, "review ok")
  assert.match(seenUrl, /gemini-3\.7-flash:generateContent/)
})

test("vertexProvider_httpError_noBodyLeak", async () => {
  const complete = createVertexCompletion(
    {
      environment: "dev",
      projectId: "p",
      models,
      fetchImpl: async () =>
        new Response("secret-prompt-body", { status: 403 }),
    },
    async () => "tok",
  )
  await assert.rejects(
    () =>
      complete({
        system: "s",
        messages: [],
        model: "gemini-3.7-flash",
      }),
    (e: Error) => {
      assert.match(e.message, /HTTP 403/)
      assert.doesNotMatch(e.message, /secret-prompt/)
      return true
    },
  )
})