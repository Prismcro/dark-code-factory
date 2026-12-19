export type TaskRef = { id: string; boardId: string; statusId: string }
export type AttachmentRef = { taskId: string; id: string; name: string; size: number }
export type ShopUpTask = TaskRef & { attachments: AttachmentRef[] }
export type StatusIntent = { taskId: string; boardId: string; from: string; to: string; actorId: string; marker: string; note: string }

type Json = Record<string, unknown>

function object(value: unknown): Json {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Invalid ShopUp response object")
  return value as Json
}

function list(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw new Error("Invalid ShopUp response list")
  return value
}

function id(value: unknown): string {
  if (typeof value !== "number" && typeof value !== "string") throw new Error("Invalid ShopUp ID")
  const text = String(value)
  if (!/^[1-9]\d*$/.test(text) || !Number.isSafeInteger(Number(text))) throw new Error("Invalid ShopUp ID")
  return text
}

function text(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) throw new Error("Invalid ShopUp text")
  return value
}

export function statusNote(intent: StatusIntent): string {
  if (!/^[a-zA-Z0-9_-]+$/.test(intent.marker)) throw new Error("Invalid ShopUp transition marker")
  const note = `${text(intent.note)}\n\n[dcf:${intent.marker} ${id(intent.from)}→${id(intent.to)}]`
  if (note.length > 10_000) throw new Error("ShopUp note is too long")
  return note
}

export function createShopUp(options: { origin: string; token: string; workspaceId: string; fetch?: typeof fetch }) {
  const origin = new URL(options.origin)
  if (origin.protocol !== "https:" || origin.username || origin.password || origin.href !== `${origin.origin}/`) {
    throw new Error("ShopUp origin must be an HTTPS origin")
  }
  const workspaceId = id(options.workspaceId)
  const fetcher = options.fetch ?? fetch
  const headers = { Authorization: `Bearer ${text(options.token)}`, Accept: "application/json" }
  const taskPath = (taskId: string) => `/api/v1/tasks/${id(taskId)}`

  async function request(path: string, method = "GET", body?: unknown) {
    return fetcher(new URL(path, origin), {
      method,
      redirect: "error",
      headers: body === undefined ? headers : { ...headers, "Content-Type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  }

  async function data(path: string, method = "GET", body?: unknown) {
    const response = await request(path, method, body)
    if (!response.ok) throw new Error(`ShopUp ${method} returned ${response.status}`)
    return response.json() as Promise<unknown>
  }

  async function* tasks(boardId: string, statusId?: string): AsyncGenerator<TaskRef> {
    const filters = new URLSearchParams({ board_id: id(boardId), per_page: "200" })
    if (statusId !== undefined) filters.set("status_id", id(statusId))
    // ponytail: cap a single-board scan at 50 pages, and fail loudly instead of silently missing work.
    for (let page = 1; page <= 50; page++) {
      filters.set("page", String(page))
      const result = object(await data(`/api/v1/workspaces/${workspaceId}/tasks?${filters}`))
      if (result.current_page !== page || !Number.isSafeInteger(result.last_page) || Number(result.last_page) < page) {
        throw new Error("Invalid ShopUp task pagination")
      }
      for (const item of list(result.data)) {
        const row = object(item)
        const task = { id: id(row.id), boardId: id(row.board_id), statusId: id(row.status_id) }
        if (id(row.workspace_id) === workspaceId && task.boardId === boardId &&
            (statusId === undefined || task.statusId === statusId)) yield task
      }
      if (page === result.last_page) return
    }
    throw new Error("ShopUp board exceeds the pilot pagination limit")
  }

  // The token API has no task-show route. Re-fetch one known task within its
  // board; only listReady is used for discovery and it always filters by lane.
  async function findTask(boardId: string, taskId: string): Promise<TaskRef | null> {
    id(taskId)
    for await (const task of tasks(boardId)) if (task.id === taskId) return task
    return null
  }

  async function listAttachments(taskId: string): Promise<AttachmentRef[]> {
    return list(object(await data(`${taskPath(taskId)}/attachments`)).data).map((item) => {
      const row = object(item)
      const size = Number(row.size)
      if (!Number.isSafeInteger(size) || size < 0 || row.size == null) throw new Error("Invalid ShopUp attachment size")
      return { taskId, id: id(row.id), name: text(row.filename), size }
    })
  }

  function isNote(value: unknown, intent: StatusIntent): boolean {
    const row = object(value)
    return String(row.task_id) === intent.taskId && String(row.user_id) === intent.actorId && row.body === statusNote(intent)
  }

  return {
    async listReady(boardId: string, statusId: string): Promise<TaskRef[]> {
      const found = new Map<string, TaskRef>()
      for await (const task of tasks(boardId, statusId)) found.set(task.id, task)
      return [...found.values()]
    },
    async getBoard(boardId: string) {
      const response = await request(`/api/v1/boards/${id(boardId)}`)
      if (response.status === 404) return null
      if (!response.ok) throw new Error(`ShopUp GET returned ${response.status}`)
      const row = object(await response.json())
      if (id(row.id) !== boardId || id(row.workspace_id) !== workspaceId) throw new Error("ShopUp board scope mismatch")
      return { id: boardId, name: text(row.name), statuses: list(row.statuses).map((value) => {
        const status = object(value)
        if (id(status.board_id) !== boardId) throw new Error("ShopUp status board mismatch")
        return { id: id(status.id), name: text(status.name) }
      }) }
    },
    findTask,
    listAttachments,
    async getTask(boardId: string, taskId: string): Promise<ShopUpTask | null> {
      const task = await findTask(boardId, taskId)
      return task && { ...task, attachments: await listAttachments(taskId) }
    },
    async downloadAttachment(ref: AttachmentRef): Promise<Uint8Array> {
      // Reconstruct from scoped IDs; do not follow the returned download URL.
      if (!Number.isSafeInteger(ref.size) || ref.size < 0 || ref.size > 16 * 1024 * 1024) {
        throw new Error("ShopUp attachment size exceeds the pilot limit")
      }
      const response = await request(`${taskPath(ref.taskId)}/attachments/${id(ref.id)}`)
      if (!response.ok) throw new Error(`ShopUp attachment returned ${response.status}`)
      const bytes = new Uint8Array(ref.size)
      const reader = response.body?.getReader()
      let offset = 0
      if (reader) {
        try {
          for (;;) {
            const chunk = await reader.read()
            if (chunk.done) break
            if (offset + chunk.value.length > bytes.length) throw new Error("ShopUp attachment size mismatch")
            bytes.set(chunk.value, offset)
            offset += chunk.value.length
          }
        } finally {
          await reader.cancel().catch(() => undefined)
          reader.releaseLock()
        }
      }
      if (offset !== bytes.length) throw new Error("ShopUp attachment size mismatch")
      return bytes
    },
    async setStatus(intent: StatusIntent, afterPatch?: () => Promise<void>): Promise<"applied" | "lane_changed"> {
      const note = statusNote(intent)
      id(intent.actorId)
      const task = await findTask(intent.boardId, intent.taskId)
      if (task?.statusId !== intent.from) return "lane_changed"
      const row = object(await data(taskPath(intent.taskId), "PATCH", { status_id: Number(intent.to) }))
      if (id(row.id) !== task.id || id(row.board_id) !== task.boardId ||
          id(row.workspace_id) !== workspaceId || id(row.status_id) !== intent.to) throw new Error("ShopUp status acknowledgement mismatch")
      await afterPatch?.()
      await this.postStatusNote(intent, note)
      return "applied"
    },
    async postStatusNote(intent: StatusIntent, note = statusNote(intent)): Promise<void> {
      if (!isNote(await data(`${taskPath(intent.taskId)}/comments`, "POST", { body: note }), intent)) {
        throw new Error("ShopUp note acknowledgement mismatch")
      }
    },
    async observeTransition(intent: StatusIntent): Promise<"applied" | "not-applied" | "unknown"> {
      const task = await findTask(intent.boardId, intent.taskId)
      if (task?.statusId !== intent.to) return "unknown"
      const comments = list(await data(`${taskPath(intent.taskId)}/comments`))
      return comments.some((comment) => isNote(comment, intent)) ? "applied" : "unknown"
    },
    async findComment(taskId: string, actorId: string, body: string): Promise<boolean> {
      return list(await data(`${taskPath(taskId)}/comments`)).some((value) => {
        const row = object(value)
        return String(row.task_id) === taskId && String(row.user_id) === actorId && row.body === body
      })
    },
    async addComment(taskId: string, actorId: string, body: string): Promise<void> {
      const row = object(await data(`${taskPath(taskId)}/comments`, "POST", { body }))
      if (String(row.task_id) !== taskId || String(row.user_id) !== actorId || row.body !== body) {
        throw new Error("ShopUp comment acknowledgement mismatch")
      }
    },
  }
}
