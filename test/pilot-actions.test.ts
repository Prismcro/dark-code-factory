import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { randomInt } from "node:crypto"
import test from "node:test"
import { promisify } from "node:util"
import { createActions, createDispatchCoordinator, mayBind } from "../src/pilot/actions.ts"
import type { JobIdentity, RunMetadata } from "../src/pilot/actions.ts"
import type { DispatchIntent } from "../src/pilot/intake.ts"
import type { RunRow } from "../src/pilot/run-store.ts"

const intent: DispatchIntent = {
  runId: "id", taskId: "2", boardId: "8", repo: "owner/target", expectedLane: "6",
  baseBranch: "main", baseSha: "abc", correlation: "dcf-id",
  snapshot: { version: 1, spec: "s", architecture: "p", originalArchitecture: "op", gzip: null, holdout: "h", ignoredHeading: false },
}
const settings = { repo: "owner/factory", branch: "main", appActorId: "42" }
const identity: JobIdentity = {
  repo: settings.repo, workflowRef: `${settings.repo}/.github/workflows/shopup-pilot.yml@refs/heads/main`,
  event: "workflow_dispatch", runId: "101", runAttempt: "1", role: "build",
}
const metadata: RunMetadata = { id: 101, run_attempt: 1, event: "workflow_dispatch", actor: { id: 42 },
  head_branch: "main", path: ".github/workflows/shopup-pilot.yml", display_title: "ShopUp dcf-id" }

test("returned_run_id_binds_once; in-flight callers wait", () => {
  assert.equal(mayBind(settings, intent, identity, { phase: "sending" }), "wait")
  assert.equal(mayBind(settings, intent, identity, { phase: "sent", runId: "101" }), "bind")
  assert.equal(mayBind(settings, intent, identity, { phase: "sent", runId: "102" }), "deny")
})

test("lost_response_needs_attributable_app_dispatch; human_dispatch_with_matching_input_is_denied", () => {
  assert.equal(mayBind(settings, intent, identity, { phase: "ambiguous" }, metadata), "bind")
  assert.equal(mayBind({ ...settings, appActorId: undefined }, intent, identity, { phase: "ambiguous" }, metadata), "deny")
  assert.equal(mayBind(settings, intent, identity, { phase: "ambiguous" }, { ...metadata, actor: { id: 43 } }), "deny")
  assert.equal(mayBind(settings, intent, identity, { phase: "ambiguous" }, { ...metadata, display_title: "ShopUp dcf-other" }), "deny")
})

test("rerun_and_duplicate_cannot_bind", () => {
  for (const other of [
    { ...identity, runAttempt: "2" }, { ...identity, role: "publish" as const },
    { ...identity, workflowRef: identity.workflowRef.replace("main", "other") }, { ...identity, repo: "other/factory" },
  ]) {
    assert.equal(mayBind(settings, intent, other, { phase: "sent", runId: "101" }), "deny")
  }
})

test("dispatch pins the factory ref and sends no holdout or credentials", async () => {
  const actions = createActions({
    ...settings,
    github: {
      async request(repo, path, init) {
        assert.equal(repo, "owner/factory")
        assert.match(path, /\/shopup-pilot.yml\/dispatches$/)
        assert.deepEqual(JSON.parse(String(init?.body)), { ref: "main", inputs: { run_id: "id", correlation: "dcf-id" } })
        return Response.json({ workflow_run_id: 101 })
      },
    },
  })
  assert.deepEqual(await actions.dispatch(intent), { phase: "sent", runId: "101" })
})

test("accepted dispatch with no recorded response binds from attributable Actions metadata", async () => {
  const row: RunRow = { id: intent.runId, state: "DISPATCHED", data: { dispatch: { phase: "sending" } },
    task_id: intent.taskId, board_id: intent.boardId, fence: "", created_at: "", updated_at: "", lease_until: "" }
  const routes: string[] = []
  let observed = { ...metadata, actor: { id: 43 } }
  const coordinator = createDispatchCoordinator(settings, {
    async getRun() { return row },
    async rpc<T>(name: string, payload: Record<string, unknown>) {
      routes.push(name)
      if (name === "pilot_record_dispatch") row.data.dispatch = payload.p_result
      return true as T
    },
  }, {
    async dispatch() { assert.fail("Recovery must not re-dispatch") },
    async run() { return observed },
  })
  assert.equal(await coordinator.bindFirstAttempt(intent, identity), "wait")
  assert.deepEqual(routes, [])
  observed = metadata
  assert.equal(await coordinator.bindFirstAttempt(intent, identity), "bind")
  assert.deepEqual(routes, ["pilot_record_dispatch", "pilot_bind_action"])
})

test("binding compare-and-set gives exactly one Actions run authority", { skip: !process.env.PILOT_TEST_DB_URL }, async () => {
  const exec = promisify(execFile)
  async function sql(statement: string) {
    const { stdout } = await exec("psql", [process.env.PILOT_TEST_DB_URL!, "-XAt", "-v", "ON_ERROR_STOP=1", "-c", statement])
    return stdout.trim()
  }
  const board = randomInt(1000, 1_000_000_000)
  const task = randomInt(1000, 1_000_000_000)
  await sql(`insert into pilot_projects(board_id,project) values ('${board}','{}');
    insert into pilot_tickets(task_id,board_id) values ('${task}','${board}')`)
  await sql(`insert into pilot_runs(task_id,board_id,state,data) values ('${task}','${board}','DISPATCHED','{"dispatchIntent":{}}')`)
  const run = await sql(`select id from pilot_runs where task_id='${task}'`)
  assert.equal(await sql(`select pilot_begin_dispatch('${run}')`), "t")
  assert.equal(await sql(`select pilot_begin_dispatch('${run}')`), "f")
  assert.equal(await sql(`select pilot_record_dispatch('${run}','{"phase":"ambiguous"}')`), "t")
  const results = await Promise.all(["101", "102"].map((id) => sql(`select pilot_bind_action('${run}','${id}',true)`)))
  assert.deepEqual(results.sort(), ["f", "t"])
  assert.equal(await sql(`select state from pilot_runs where id='${run}'`), "CODE_GEN")
})
