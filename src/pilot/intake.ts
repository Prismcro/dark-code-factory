import { decideClaim } from "../registry/claim.ts"
import { checkClaimPin } from "../registry/project.ts"
import type { Board, TicketFiles } from "../registry/types.ts"
import type { createRunStore, RunRow } from "./run-store.ts"
import type { createSnapshotter, SnapshotRefs } from "./snapshot.ts"
import type { createShopUp, StatusIntent } from "./shopup.ts"

export type IntakeMessage = { boardId: string; taskId: string; runId?: string }
type Config = { enabled: boolean; boardId: string; owner: string; factoryRepo: string; ready: string; inProgress: string; escalated: string; actorId: string }
export type DispatchIntent = {
  runId: string; taskId: string; boardId: string; repo: string; repoId?: number; expectedLane: string
  baseBranch: string; baseSha: string; snapshot: SnapshotRefs; correlation: string
}
type WriteIntent = { status: StatusIntent; dispatch: DispatchIntent | null }

type Ports = {
  config: Config
  store: Pick<ReturnType<typeof createRunStore>, "getProject" | "tryClaim" | "getRun" | "takeLease" | "staleRuns" | "advanceOwned" | "releaseOwned">
  shop: Pick<ReturnType<typeof createShopUp>, "listReady" | "findTask" | "listAttachments" | "setStatus" | "observeTransition"> &
    { getBoard(boardId: string): Promise<Board | null> }
  freeze: ReturnType<typeof createSnapshotter>
  base(repo: string, repoId?: number): Promise<{ branch: string; sha: string }>
  enqueue(message: IntakeMessage): Promise<void>
  onDispatched(intent: DispatchIntent): Promise<void>
  now?: () => Date
}

const CLAIM_DEADLINE_MS = 15 * 60 * 1000

export function createIntake(ports: Ports) {
  const { config, store, shop } = ports
  const now = ports.now ?? (() => new Date())
  const enabled = config.enabled && config.boardId !== "103"

  async function finishWrite(row: RunRow, intent: WriteIntent) {
    const state = intent.dispatch ? "DISPATCHED" : "ESCALATED"
    const patch = {
      expectedLane: intent.status.to,
      dispatchIntent: intent.dispatch,
      reconciliationRequired: false,
      statusWriteComplete: true,
    }
    if (await store.advanceOwned(row, "CLAIMED", state, patch) && intent.dispatch) await ports.onDispatched(intent.dispatch)
  }

  async function startWrite(row: RunRow, dispatch: DispatchIntent | null, note: string) {
    const status: StatusIntent = {
      taskId: row.task_id, boardId: row.board_id, from: config.ready, to: dispatch ? config.inProgress : config.escalated,
      actorId: config.actorId, marker: row.id, note,
    }
    const intent = { status, dispatch }
    if (!await store.advanceOwned(row, "CLAIMED", "CLAIMED", { statusIntent: intent })) return
    const result = await shop.setStatus(status, async () => {
      if (!await store.advanceOwned(row, "CLAIMED", "CLAIMED", { statusPatchAcknowledged: true })) {
        throw new Error("Pilot claim ownership changed after ShopUp status write")
      }
    })
    if (result === "lane_changed") {
      await store.advanceOwned(row, "CLAIMED", "CANCELLED", { reason: "human_move_before_intake_write" })
      return
    }
    await finishWrite(row, intent)
  }

  return {
    async discoverReady() {
      if (!enabled || !await store.getProject(config.boardId)) return
      for (const task of await shop.listReady(config.boardId, config.ready)) {
        await ports.enqueue({ boardId: task.boardId, taskId: task.id })
      }
    },
    async sweepIntake() {
      if (!enabled) return
      for (const row of await store.staleRuns(config.boardId, now(), ["CLAIMED", "DISPATCHED"])) {
        if (row.state === "DISPATCHED" && row.data.actionsRunId) continue
        await ports.enqueue({ boardId: row.board_id, taskId: row.task_id, runId: row.id })
      }
    },
    async consume(message: IntakeMessage) {
      if (!enabled || message.boardId !== config.boardId || !/^[1-9]\d*$/.test(message.taskId)) return
      const project = await store.getProject(config.boardId)
      if (!project || project.boardId !== config.boardId || project.mergeSwitch ||
          project.repo.toLowerCase() === config.factoryRepo.toLowerCase()) return
      let row: RunRow | null
      if (message.runId) {
        const existing = await store.getRun(message.runId)
        if (existing?.board_id !== config.boardId || existing.task_id !== message.taskId ||
            (existing.state !== "CLAIMED" && existing.state !== "DISPATCHED")) return
        row = await store.takeLease(message.runId)
      } else {
        row = await store.tryClaim(message.taskId, config.boardId)
      }
      if (!row) return
      if (row.state === "DISPATCHED") {
        if (!row.data.actionsRunId && row.data.dispatchIntent) await ports.onDispatched(row.data.dispatchIntent as DispatchIntent)
        return
      }
      const pending = row.data.statusIntent as WriteIntent | undefined
      if (pending) {
        const observation = await shop.observeTransition(pending.status)
        if (observation === "applied") await finishWrite(row, pending)
        else await store.advanceOwned(row, "CLAIMED", "CLAIMED", {
          reconciliationRequired: true,
          reconciliationReason: row.data.statusPatchAcknowledged ? "status_note_unconfirmed" : "status_patch_unconfirmed",
        })
        return
      }
      const task = await shop.findTask(config.boardId, row.task_id)
      if (!task || task.statusId !== config.ready || now().getTime() - Date.parse(row.created_at) > CLAIM_DEADLINE_MS) {
        await store.releaseOwned(row, "CLAIMED")
        return
      }
      const board = await shop.getBoard(config.boardId)
      const pin = checkClaimPin(project.repo, board, config.owner)
      if (!pin.ok) {
        await startWrite(row, null, `Factory intake refused: ${pin.refusal.code}.`)
        return
      }
      const frozen = await ports.freeze(row, { ...task, attachments: await shop.listAttachments(row.task_id) }, project)
      const files: TicketFiles = frozen.ok
        ? { status: "ok", spec: frozen.refs.spec, architecture: frozen.refs.architecture, holdout: frozen.refs.holdout }
        : { status: "unavailable", files: frozen.fault.files }
      const decision = decideClaim({
        registered: project, row: { status: "claimed" }, column: "ready_to_build", board, owner: config.owner,
        files, architectureReturnsUsed: 0, unadvanceable: false,
      })
      if (decision.move === "escalate" && !frozen.ok) {
        await startWrite(row, null, `Factory intake refused: missing, ambiguous, or unreadable ${frozen.fault.files.join(", ")} evidence.`)
        return
      }
      if (decision.move !== "dispatch" || !frozen.ok) throw new Error(`Unexpected pilot claim move: ${decision.move}`)
      const base = await ports.base(project.repo, project.repoId)
      await startWrite(row, {
        runId: row.id, taskId: row.task_id, boardId: row.board_id, repo: project.repo, repoId: project.repoId, expectedLane: config.inProgress,
        baseBranch: base.branch, baseSha: base.sha, snapshot: frozen.refs, correlation: `dcf-${row.id}`,
      }, `Factory started the build.${frozen.refs.ignoredHeading ? " Holdout attachment takes precedence over Holdout when." : ""}`)
    },
  }
}
