import assert from "node:assert/strict"
import test from "node:test"
import { createShopUp } from "../src/pilot/shopup.ts"

const row = { id: 21, board_id: 8, workspace_id: 7, status_id: 6 }
const intent = { taskId: "21", boardId: "8", from: "5", to: "6", actorId: "9", marker: "run-abc", note: "Starting" }
const note = "Starting\n\n[dcf:run-abc 5→6]"
const json = (body: unknown) => Response.json(body)

function client(handler: (url: URL, init?: RequestInit) => Response) {
  return createShopUp({
    origin: "https://shopup.invalid",
    token: "test-token",
    workspaceId: "7",
    fetch: async (url, init) => handler(new URL(String(url)), init),
  })
}

test("lists_only_requested_board_and_ready_lane_on_every_page", async () => {
  const pages: string[] = []
  const shop = client((url) => {
    assert.equal(url.pathname, "/api/v1/workspaces/7/tasks")
    assert.equal(url.searchParams.get("board_id"), "8")
    assert.equal(url.searchParams.get("status_id"), "6")
    const page = url.searchParams.get("page")!
    pages.push(page)
    return json({
      data: page === "1" ? [row] : [{ ...row, id: 22 }, { ...row, id: 23, board_id: 99 }, { ...row, id: 24, status_id: 4 }],
      current_page: Number(page),
      last_page: 2,
    })
  })
  assert.deepEqual((await shop.listReady("8", "6")).map((task) => task.id), ["21", "22"])
  assert.deepEqual(pages, ["1", "2"])
})

test("lane_equality_is_not_write_attribution", async () => {
  for (const [comments, expected] of [
    [[], "unknown"],
    [[{ task_id: 21, user_id: 42, body: note }], "unknown"],
    [[{ task_id: 22, user_id: 9, body: note }], "unknown"],
    [[{ task_id: 21, user_id: 9, body: note.replace("5→6", "4→6") }], "unknown"],
    [[{ task_id: 21, user_id: 9, body: note }], "applied"],
  ] as const) {
    const shop = client((url) => url.pathname.endsWith("/comments") ? json(comments) :
      json({ data: [row], current_page: 1, last_page: 1 }))
    assert.equal(await shop.observeTransition(intent), expected)
  }
})

test("reads attachment metadata and rejects unavailable or truncated bytes", async () => {
  const shop = client((url) => {
    if (url.pathname.endsWith("/tasks")) return json({ data: [row], current_page: 1, last_page: 1 })
    if (url.pathname.endsWith("/attachments")) return json({ data: [
      { id: 1, filename: "spec.md", size: 2, download_url: "https://untrusted.invalid/" },
      { id: 2, filename: "plan.md", size: 2 },
      { id: 3, filename: "extra.md", size: 2 },
    ] })
    if (url.pathname.endsWith("/1")) return new Response("OK")
    if (url.pathname.endsWith("/2")) return new Response("x")
    return new Response(null, { status: 404 })
  })
  const task = await shop.getTask("8", "21")
  assert.ok(task)
  assert.deepEqual(await shop.downloadAttachment(task.attachments[0]!), new Uint8Array([79, 75]))
  await assert.rejects(shop.downloadAttachment(task.attachments[1]!), /size/)
  await assert.rejects(shop.downloadAttachment(task.attachments[2]!), /404/)
})

test("does not post a note unless the scoped transition is acknowledged", async () => {
  for (const initial of [5, 6]) {
    const methods: string[] = []
    const shop = client((url, init) => {
      methods.push(init?.method ?? "GET")
      if (url.pathname.endsWith("/tasks")) return json({ data: [{ ...row, status_id: initial }], current_page: 1, last_page: 1 })
      if (url.pathname.endsWith("/comments")) {
        assert.deepEqual(JSON.parse(String(init?.body)), { body: note })
        return json({ task_id: 21, user_id: 9, body: note })
      }
      assert.deepEqual(JSON.parse(String(init?.body)), { status_id: 6 })
      return json(row)
    })
    if (initial === 5) await shop.setStatus(intent)
    else await assert.rejects(shop.setStatus(intent), /lane changed/)
    assert.deepEqual(methods, initial === 5 ? ["GET", "PATCH", "POST"] : ["GET"])
  }
})
