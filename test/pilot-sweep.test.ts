import assert from "node:assert/strict"
import test from "node:test"
import { createSweep } from "../src/pilot/sweep.ts"
import type { RunRow } from "../src/pilot/run-store.ts"

const now = new Date("2026-12-19T13:00:00Z")
const published = { number: 42, url: "https://github.com/owner/pilot/pull/42", headSha: "verified" }

function fixture(options: { state?: RunRow["state"]; published?: boolean; moved?: boolean; dead?: boolean; prior?: boolean; loseBacklink?: boolean; unowned?: boolean; losePriorLink?: boolean } = {}) {
  const trace: string[] = []
  let lane = options.moved ? "3" : "6"
  let link = false
  let priorLinked = false
  const row: RunRow = {
    id: "run", task_id: "21", board_id: "8", state: options.state ?? "CODE_GEN", data: {
      expectedLane: "6", heartbeat: "2026-12-19T12:15:00Z", actionsRunId: "101", executionRetries: 2,
      dispatchIntent: { runId: "run", taskId: "21", boardId: "8", repo: "owner/pilot" },
      ...(options.state === "PUBLISH" ? { publishIntent: { headSha: "verified" } } : {}),
      ...(options.prior ? { priorPr: { number: 12, url: "https://github.com/owner/pilot/pull/12", headSha: "old" } } : {}),
    },
    fence: "fence", created_at: "2026-12-19T12:15:00Z", updated_at: "2026-12-19T12:15:00Z", lease_until: "",
  }
  const sweep = createSweep({
    config: { boardId: "8", inProgress: "6", escalated: "7", prOpen: "8", actorId: "9" },
    async rows() { return [row] },
    async lease() { return row },
    async hold() { trace.push("stop-issuance"); row.data.finishing = true; return true },
    async update(_row, state, patch) { row.state = state; Object.assign(row.data, patch); return true },
    async cancel() { trace.push("cancel") },
    async revoke() { trace.push("revoke") },
    async actionsStatus() { return options.dead ? "completed" : "in_progress" },
    async findTask() { return { id: "21", boardId: "8", statusId: lane } },
    async findPublished() { return options.published ? published : null },
    async restorePrior() { trace.push("restore-prior"); return options.unowned ? "needs_operator" : "restored" },
    async priorLink() { return priorLinked ? "linked" : "needed" },
    async addPriorLink() {
      trace.push("prior-link")
      priorLinked = true
      if (options.losePriorLink) throw new Error("lost prior link response")
    },
    async setStatus(intent) { trace.push(`lane-${intent.to}`); lane = intent.to; return "applied" },
    async observeTransition() { return "unknown" },
    async findComment() { return link },
    async addComment() {
      trace.push("comment")
      link = true
      if (options.loseBacklink) throw new Error("lost comment response")
    },
    async recordArchitectureReturn() { return true },
    async architectureReturns() { return 0 },
    now: () => now,
  })
  return { row, trace, sweep }
}

test("human_move_cancels_without_lane_rewrite", async () => {
  const f = fixture({ moved: true })
  await f.sweep()
  assert.equal(f.row.state, "CANCELLED")
  assert.deepEqual(f.trace, ["stop-issuance", "cancel", "revoke", "comment"])
})

test("lost replacement backlink acknowledgement keeps the lock and is observed without re-posting", async () => {
  const f = fixture({ state: "PUBLISH", published: true, dead: true, prior: true, losePriorLink: true })
  await assert.rejects(f.sweep(), /lost prior link response/)
  assert.equal(f.row.state, "PUBLISH")
  assert.ok(!f.trace.includes("comment"))
  await f.sweep()
  assert.equal(f.row.state, "PR_OPEN")
  assert.equal(f.trace.filter((entry) => entry === "prior-link").length, 1)
  assert.ok(f.trace.indexOf("prior-link") < f.trace.indexOf("comment"))
})

test("silent_or_hung_run_uses_no_execution_retry", async () => {
  const f = fixture()
  await f.sweep()
  assert.equal(f.row.state, "ESCALATED")
  assert.equal(f.row.data.executionRetries, 2)
  assert.deepEqual(f.trace, ["stop-issuance", "cancel", "revoke", "lane-7"])
})

test("lost_pr_or_backlink_ack_does_not_duplicate", async () => {
  const f = fixture({ state: "PUBLISH", published: true, dead: true, loseBacklink: true })
  await assert.rejects(f.sweep(), /lost comment response/)
  assert.equal(f.row.state, "PUBLISH")
  await f.sweep()
  assert.equal(f.row.state, "PR_OPEN")
  assert.equal(f.trace.filter((entry) => entry === "comment").length, 1)
  assert.equal(f.row.data.prUrl, published.url)
})

test("death_after_prior_pr_close_recovers_or_records_manual_action", async () => {
  const f = fixture({ state: "PUBLISH", prior: true, dead: true })
  await f.sweep()
  assert.equal(f.row.state, "ESCALATED")
  assert.equal(f.row.data.orphanRecovery, "restored")
  assert.ok(f.trace.indexOf("restore-prior") < f.trace.indexOf("lane-7"))
  const active = fixture({ state: "PUBLISH", prior: true })
  await active.sweep()
  assert.equal(active.row.state, "PUBLISH")
  assert.ok(!active.trace.includes("restore-prior"))
  const unowned = fixture({ state: "PUBLISH", prior: true, dead: true, unowned: true })
  await unowned.sweep()
  assert.equal(unowned.row.state, "PUBLISH")
  assert.equal(unowned.row.data.reconciliationRequired, true)
  const activeWithPr = fixture({ state: "PUBLISH", published: true })
  await activeWithPr.sweep()
  assert.equal(activeWithPr.row.state, "PUBLISH")
  assert.ok(!activeWithPr.trace.includes("lane-8"))
})
