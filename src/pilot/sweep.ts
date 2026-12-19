import type { DispatchIntent } from "./intake.ts"
import type { RunRow, RunState } from "./run-store.ts"
import type { StatusIntent, TaskRef } from "./shopup.ts"

export type PullRecord = { number: number; url: string; headSha: string }
type Config = { boardId: string; inProgress: string; escalated: string; prOpen: string; architecture?: string; actorId: string }
type Ports = {
  config: Config
  rows(): Promise<RunRow[]>
  lease(id: string): Promise<RunRow | null>
  hold(row: RunRow): Promise<boolean>
  update(row: RunRow, state: RunState, patch: Record<string, unknown>): Promise<boolean>
  cancel(id: string): Promise<void>
  revoke(row: RunRow): Promise<void>
  actionsStatus(id: string): Promise<string>
  findTask(board: string, task: string): Promise<TaskRef | null>
  findPublished(intent: DispatchIntent, headSha: string): Promise<PullRecord | null>
  restorePrior(intent: DispatchIntent, prior: PullRecord): Promise<"restored" | "untouched" | "needs_operator">
  priorLink(intent: DispatchIntent, prior: PullRecord, replacement: PullRecord): Promise<"linked" | "needed" | "untouched">
  addPriorLink(intent: DispatchIntent, prior: PullRecord, replacement: PullRecord): Promise<void>
  setStatus(intent: StatusIntent): Promise<"applied" | "lane_changed">
  observeTransition(intent: StatusIntent): Promise<"applied" | "not-applied" | "unknown">
  findComment(task: string, actor: string, body: string): Promise<boolean>
  addComment(task: string, actor: string, body: string): Promise<void>
  recordArchitectureReturn(row: RunRow, category: string): Promise<boolean>
  architectureReturns(taskId: string): Promise<number>
  now?: () => Date
}

const staleMs = 10 * 60 * 1000
const unboundMs = 15 * 60 * 1000

export function createSweep(ports: Ports) {
  const { config } = ports
  const now = ports.now ?? (() => new Date())
  async function write(row: RunRow, state: RunState, patch: Record<string, unknown>) {
    if (!await ports.update(row, state, patch)) throw new Error("Pilot sweep lost its run lease")
    Object.assign(row.data, patch)
    row.state = state
  }
  async function note(row: RunRow, body: string) {
    const text = `${body}\n\n[dcf:${row.id}:handoff]`
    if (await ports.findComment(row.task_id, config.actorId, text)) return
    if (row.data.commentPending) {
      await write(row, row.state, { reconciliationRequired: true })
      throw new Error("Pilot ShopUp comment requires reconciliation")
    }
    await write(row, row.state, { commentPending: true })
    await ports.addComment(row.task_id, config.actorId, text)
  }
  async function terminal(row: RunRow, lane: string, target: RunState, noteText: string) {
    const prior = row.data.terminalIntent as { status: StatusIntent; state: RunState } | undefined
    if (prior) {
      if (await ports.observeTransition(prior.status) === "applied") {
        await write(row, prior.state, { expectedLane: prior.status.to, reconciliationRequired: false })
      } else {
        await write(row, row.state, { reconciliationRequired: true })
      }
      return
    }
    const status: StatusIntent = { taskId: row.task_id, boardId: row.board_id, actorId: config.actorId,
      from: config.inProgress, to: lane, note: noteText, marker: `${row.id}-terminal` }
    await write(row, row.state, { terminalIntent: { status, state: target } })
    if (await ports.setStatus(status) === "lane_changed") {
      await write(row, "CANCELLED", { reason: "human_move_before_handback", reconciliationRequired: false })
      return
    }
    await write(row, target, { expectedLane: lane, reconciliationRequired: false })
  }

  async function reconcile(row: RunRow) {
    const intent = row.data.dispatchIntent as DispatchIntent | undefined
    if (!intent || row.board_id !== config.boardId || intent.runId !== row.id ||
        intent.boardId !== row.board_id || intent.taskId !== row.task_id) return
    const task = await ports.findTask(row.board_id, row.task_id)
    const pending = row.data.terminalIntent as { status: StatusIntent; state: RunState } | undefined
    if (pending) {
      await terminal(row, pending.status.to, pending.state, pending.status.note)
      return
    }
    const moved = task?.statusId !== row.data.expectedLane
    const id = typeof row.data.actionsRunId === "string" ? row.data.actionsRunId : null
    const last = Date.parse(String(row.data.heartbeat ?? row.updated_at))
    const timedOut = now().getTime() - last >= staleMs
    const unbound = !id && now().getTime() - Date.parse(row.created_at) >= unboundMs
    const status = id ? await ports.actionsStatus(id) : null
    const completed = status === "completed"
    const failure = row.data.stop ? String(row.data.stop) : null
    if (!moved && !completed && !timedOut && !unbound && !failure && !row.data.outcome && !row.data.finishing) return
    // A dispatch in progress has a separate, longer recovery deadline.
    if (!id && !moved && !unbound && (row.data.dispatch as { phase?: string } | undefined)?.phase !== "rejected") return
    if (!row.data.finishing) {
      if (!await ports.hold(row)) return
      row.data.finishing = true
    }
    if (id && !completed && (moved || timedOut || failure) && !row.data.cancellationRequested) {
      await ports.cancel(id)
      await write(row, row.state, { cancellationRequested: true })
    }
    await ports.revoke(row)

    if (row.state === "PUBLISH" && row.data.publishIntent) {
      // Cancellation acknowledges the request, not completion of in-flight GitHub writes.
      if (!completed) return
      const verified = row.data.publishIntent as { headSha: string }
      const prior = row.data.priorPr as PullRecord | undefined | null
      const published = await ports.findPublished(intent, verified.headSha).catch(async (error: unknown) => {
        await write(row, row.state, { reconciliationRequired: true })
        throw error
      })
      if (published) {
        await write(row, "PUBLISH", { prUrl: published.url, prNumber: published.number, headSha: published.headSha })
        if (prior) {
          const link = await ports.priorLink(intent, prior, published)
          if (link !== "linked" && row.data.priorLinkPending) {
            await write(row, row.state, { reconciliationRequired: true })
            return
          }
          if (link === "needed") {
            await write(row, row.state, { priorLinkPending: true })
            await ports.addPriorLink(intent, prior, published)
          }
        }
        if (task) await note(row, `Factory pull request: ${published.url}`)
        if (moved) await write(row, "CANCELLED", { reason: "human_move_after_publish" })
        else await terminal(row, config.prOpen, "PR_OPEN", "Factory published the verified change for human review.")
        return
      }
      if (prior) {
        const orphanRecovery = await ports.restorePrior(intent, prior)
        const reconciliationRequired = orphanRecovery === "needs_operator"
        await write(row, row.state, { orphanRecovery, reconciliationRequired })
        if (reconciliationRequired) return
      }
    }

    if (moved) {
      if (task) await note(row, "Factory stopped because a person moved this card; the lane was left unchanged.")
      await write(row, "CANCELLED", { reason: "human_move" })
      return
    }
    if (failure === "architecture_return" && config.architecture) {
      const category = String(row.data.category)
      if (await ports.architectureReturns(row.task_id) < 3 || row.data.architectureReturnRecorded) {
        if (!await ports.recordArchitectureReturn(row, category)) throw new Error("Architecture return lost its claim")
        await terminal(row, config.architecture, "ARCHITECTURE", `Factory review returned the plan: ${category}.`)
        return
      }
    }
    const reason = failure ?? (unbound ? "unbound_dispatch" : completed ? "silent_terminal_run" : "run_heartbeat_timeout")
    await write(row, row.state, { reason })
    await terminal(row, config.escalated, "ESCALATED", `Factory stopped: ${reason}.`)
  }

  return async function sweepBoundRuns() {
    let failure: unknown
    for (const candidate of await ports.rows()) {
      if (candidate.board_id !== config.boardId || candidate.state === "CLAIMED") continue
      try {
        const row = await ports.lease(candidate.id)
        if (row) await reconcile(row)
      } catch (error) { failure ??= error }
    }
    if (failure) throw failure
  }
}
