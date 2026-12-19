import assert from "node:assert/strict"
import { execFile } from "node:child_process"
import { randomInt } from "node:crypto"
import { promisify } from "node:util"
import test from "node:test"
import { acceptPilotSeed } from "../scripts/pilot-seed.ts"
import { createSupabase, createRunStore } from "../src/pilot/run-store.ts"

const exec = promisify(execFile)
const database = process.env.PILOT_TEST_DB_URL
const sql = async (command: string) => {
  const { stdout } = await exec("psql", [database!, "-XAt", "-v", "ON_ERROR_STOP=1", "-c", command])
  return stdout.trim()
}

test("two_database_sessions_get_one_claim; expired fence cannot mutate winner; re-sign preserves ticket budget", { skip: !database }, async () => {
  const board = randomInt(1000, 1_000_000_000)
  const task = randomInt(1000, 1_000_000_000)
  await sql(`insert into pilot_projects(board_id,project) values ('${board}','{}');
    insert into pilot_tickets(task_id,board_id,architecture_returns) values ('${task}','${board}',2)`)
  const statement = `select pilot_try_claim('${task}','${board}')::text`
  const claims = (await Promise.all([sql(statement), sql(statement)])).filter((value) => value !== "")
  assert.equal(claims.length, 1)
  const first = JSON.parse(claims[0]!)
  await sql(`update pilot_runs set lease_until=now()-interval '1 second' where id='${first.id}'`)
  const second = JSON.parse(await sql(`select pilot_take_lease('${first.id}')::text`))
  assert.notEqual(first.fence, second.fence)
  assert.equal(await sql(`select pilot_advance('${first.id}','${first.fence}','CLAIMED','DISPATCHED','{}')`), "f")
  assert.equal(await sql(`select pilot_release('${first.id}','${first.fence}','CLAIMED')`), "f")
  assert.equal(await sql(`select pilot_advance('${first.id}','${second.fence}','CLAIMED','ESCALATED','{"executionRetries":3}')`), "t")
  const next = JSON.parse(await sql(statement))
  assert.notEqual(next.id, first.id)
  assert.equal(await sql(`select data->>'executionRetries' from pilot_runs where id='${next.id}'`), "0")
  assert.equal(await sql(`select architecture_returns from pilot_tickets where task_id='${task}'`), "2")
  await sql(`update pilot_runs set data = data || '{"statusIntent":{"marker":"keep"}}' where id='${next.id}'`)
  assert.equal(await sql(`select pilot_release('${next.id}','${next.fence}','CLAIMED')`), "f")
})

test("valid only for an accepted disposable project with merge off", () => {
  const settings = { owner: "owner", factoryRepo: "owner/factory" }
  const evidence = (id: string, name: string) => ({ board: { id, name }, repo: { exists: true, appInstalled: true } })
  const yaml = (board: string, name: string, merge: boolean) => `
board_id: "${board}"
repo: owner/${name}
merge_switch: ${merge}
run:
  setup: npm ci
  boot: npm start
  ready: {path: /health, timeout_seconds: 30}
`
  assert.equal(acceptPilotSeed("pilot.yaml", yaml("8", "pilot", false), evidence("8", "pilot"), settings).repo, "owner/pilot")
  assert.throws(() => acceptPilotSeed("pilot.yaml", yaml("103", "pilot", false), evidence("103", "pilot"), settings), /pilot board/)
  assert.throws(() => acceptPilotSeed("pilot.yaml", yaml("8", "pilot", true), evidence("8", "pilot"), settings), /merge/)
  assert.throws(() => acceptPilotSeed("factory.yaml", yaml("8", "factory", false), evidence("8", "factory"), settings), /factory_repo/)
  assert.throws(() => acceptPilotSeed("factory.yaml", yaml("8", "factory", false), evidence("8", "factory"),
    { ...settings, factoryRepo: "Owner/Factory" }), /factory_repo/)
})

test("store uses fenced RPC and preserves missing claims across HTTP", async () => {
  const calls: unknown[] = []
  const store = createRunStore(createSupabase({
    url: "https://db.invalid",
    key: "test",
    fetch: async (target, init) => {
      calls.push([new URL(String(target)).pathname, JSON.parse(String(init?.body))])
      return Response.json(calls.length === 1 ? null : false)
    },
  }))
  assert.equal(await store.tryClaim("21", "8"), null)
  assert.equal(await store.releaseOwned({ id: "run", fence: "fence" }, "CLAIMED"), false)
  assert.deepEqual(calls, [
    ["/rest/v1/rpc/pilot_try_claim", { p_task: "21", p_board: "8" }],
    ["/rest/v1/rpc/pilot_release", { p_run: "run", p_fence: "fence", p_expected: "CLAIMED" }],
  ])
})
