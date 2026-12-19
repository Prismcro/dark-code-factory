import assert from "node:assert/strict"
import test from "node:test"
import { createIntake } from "../src/pilot/intake.ts"
import type { RunRow } from "../src/pilot/run-store.ts"
import type { StatusIntent } from "../src/pilot/shopup.ts"

const project = { boardId: "8", boardName: "pilot", repo: "owner/pilot", mergeSwitch: false, tokenCap: 200000,
  run: { setup: "npm ci", boot: "npm start", ready: { path: "/health", timeout_seconds: 30 }, env: {}, services: [], checks: [], holdout_checks: [] } }

function fixture(options: { moved?: boolean; lateMove?: boolean; unpinned?: boolean; disabled?: boolean; outcome?: "ambiguous" | "applied"; duplicate?: boolean } = {}) {
  const messages: unknown[] = []
  const trace: string[] = []
  const row: RunRow = { id: "run", fence: "fence", task_id: "21", board_id: "8", state: "CLAIMED",
    created_at: "2026-12-19T10:00:00Z", updated_at: "2026-12-19T10:00:00Z", lease_until: "2026-12-19T10:02:00Z", data: {} }
  let time = new Date("2026-12-19T10:00:00Z")
  const intake = createIntake({
    config: { boardId: "8", owner: "owner", factoryRepo: "owner/factory", ready: "5", inProgress: "6", escalated: "7", actorId: "9", enabled: !options.disabled },
    store: {
      async getProject() { return project },
      async tryClaim() { return options.duplicate ? null : row },
      async getRun() { return row },
      async takeLease() { return row },
      async staleRuns() { return [row] },
      async advanceOwned(_held, expected, state, patch = {}) {
        assert.equal(row.state, expected)
        row.state = state
        Object.assign(row.data, patch)
        trace.push(state)
        return true
      },
      async releaseOwned() { trace.push("released"); return true },
    },
    shop: {
      async listReady() { return [{ id: "21", boardId: "8", statusId: "5" }] },
      async findTask() { return { id: "21", boardId: "8", statusId: options.moved ? "4" : "5" } },
      async getBoard() { return { id: "8", name: options.unpinned ? "renamed" : "pilot" } },
      async listAttachments() { trace.push("attachments"); return [] },
      async setStatus(intent: StatusIntent) {
        if (options.lateMove) return "lane_changed"
        trace.push(`status-${intent.to}`)
        if (options.outcome) throw new Error("response lost")
        return "applied"
      },
      async observeTransition() { return options.outcome === "applied" ? "applied" : "unknown" },
    },
    async freeze() { return { ok: true, refs: { version: 1, spec: "s", architecture: "p", originalArchitecture: "op", holdout: null, gzip: null, ignoredHeading: false } } },
    async base(repo) {
      assert.equal(repo, "owner/pilot")
      trace.push("resolve-base")
      return { branch: "main", sha: "abc" }
    },
    async enqueue(message) { messages.push(message) },
    async onDispatched(intent) { trace.push(`dispatch-${intent.repo}`) },
    now: () => time,
  })
  return { intake, row, messages, trace, advanceClock: () => { time = new Date("2026-12-19T11:00:00Z") } }
}

test("moved_after_listing_stops_before_attachment_io", async () => {
  const f = fixture({ moved: true })
  await f.intake.consume({ boardId: "8", taskId: "21" })
  assert.deepEqual(f.trace, ["released"])
})

test("definite no-write after rechecking the lane ends the claim without dispatch", async () => {
  const f = fixture({ lateMove: true })
  await f.intake.consume({ boardId: "8", taskId: "21" })
  assert.equal(f.row.state, "CANCELLED")
  assert.equal(f.row.data.reason, "human_move_before_intake_write")
  assert.ok(!f.trace.some((entry) => entry.startsWith("status-") || entry.startsWith("dispatch-")))
})

test("pin_drift_never_retargets", async () => {
  const f = fixture({ unpinned: true })
  await f.intake.consume({ boardId: "8", taskId: "21" })
  assert.equal(f.row.state, "ESCALATED")
  assert.ok(f.trace.includes("status-7"))
  assert.ok(!f.trace.includes("attachments"))
  assert.ok(!f.trace.includes("resolve-base"))
})

test("status_response_lost_through_deadline_keeps_lock", async () => {
  const f = fixture({ outcome: "ambiguous" })
  await assert.rejects(f.intake.consume({ boardId: "8", taskId: "21" }), /response lost/)
  f.advanceClock()
  await f.intake.consume({ boardId: "8", taskId: "21", runId: "run" })
  assert.ok(f.row.data.statusIntent)
  assert.equal(f.row.data.reconciliationRequired, true)
  assert.equal(f.row.state, "CLAIMED")
  assert.deepEqual(f.trace.filter((entry) => entry === "status-6"), ["status-6"])
  assert.ok(!f.trace.includes("released"))
})

test("attributed success hands off once, but disabled kickoff and losing delivery are inert", async () => {
  const f = fixture({ outcome: "applied" })
  await assert.rejects(f.intake.consume({ boardId: "8", taskId: "21" }), /response lost/)
  await f.intake.consume({ boardId: "8", taskId: "21", runId: "run" })
  assert.equal(f.row.state, "DISPATCHED")
  assert.deepEqual(f.trace.filter((entry) => entry === "dispatch-owner/pilot"), ["dispatch-owner/pilot"])
  for (const other of [fixture({ disabled: true }), fixture({ duplicate: true })]) {
    await other.intake.consume({ boardId: "8", taskId: "21" })
    assert.deepEqual(other.trace, [])
  }
})
