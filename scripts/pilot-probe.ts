import { completeAnthropic } from "../src/demo/provider.ts"
import { createActions, createGitHubApp, githubApiVersion } from "../src/pilot/actions.ts"
import { createShopUp } from "../src/pilot/shopup.ts"

function requireEnv(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`Missing ${name}`)
  return value
}

async function main() {
  if (process.argv[2] === "inference") {
    for (const role of ["WRITER", "REVIEWER"]) {
      const model = requireEnv(`PILOT_${role}_MODEL`)
      const result = await completeAnthropic({ model, system: "Reply briefly.", messages: [{ role: "user", content: "Reply OK." }] })
      if (!result.text.trim()) throw new Error(`Pilot ${role.toLowerCase()} probe got no text`)
      const usage = result.usage as Record<string, unknown> | undefined
      if (!Number.isSafeInteger(usage?.input_tokens) || !Number.isSafeInteger(usage?.output_tokens)) {
        throw new Error(`Pilot ${role.toLowerCase()} probe got no token usage`)
      }
      console.log(JSON.stringify({ role, model, input: usage?.input_tokens, output: usage?.output_tokens,
        cacheRead: usage?.cache_read_input_tokens ?? 0, cacheCreated: usage?.cache_creation_input_tokens ?? 0 }))
    }
    return
  }
  if (process.argv[2] === "github") {
    const repo = requireEnv("PILOT_FACTORY_REPO")
    const branch = requireEnv("PILOT_FACTORY_BRANCH")
    const github = createGitHubApp({ id: requireEnv("GITHUB_APP_ID"), privateKey: requireEnv("GITHUB_APP_PRIVATE_KEY") })
    const actions = createActions({ repo, branch, github })
    const base = await actions.base(repo)
    if (base.branch !== branch) throw new Error("Configured factory workflow ref is not the GitHub default branch")
    const runId = process.env.PILOT_ACTIONS_RUN_ID
    const run = runId ? await actions.run(runId) : null
    console.log(JSON.stringify({ repo, branch, apiVersion: githubApiVersion, run: run && {
      id: run.id, actorId: run.actor.id, event: run.event, path: run.path, branch: run.head_branch, attempt: run.run_attempt,
    }, dispatchResponseProbed: false, roleClaimsProbed: false }))
    return
  }
  if (process.argv[2] !== "shopup") throw new Error("Usage: pilot-probe.ts shopup | github | inference")
  const boardId = requireEnv("PILOT_SHOPUP_BOARD_ID")
  if (boardId === "103") throw new Error("Board 103 is not a pilot target")
  const shop = createShopUp({
    origin: process.env.SHOPUP_ORIGIN ?? "https://tasks.shopup.vip",
    token: requireEnv("SHOPUP_TOKEN"),
    workspaceId: requireEnv("SHOPUP_WORKSPACE_ID"),
  })
  const board = await shop.getBoard(boardId)
  if (!board) throw new Error("Pilot board not found")
  const ready = board.statuses.filter((lane) => lane.name.trim().toLowerCase() === "ready to build")
  if (ready.length !== 1) throw new Error("Expected one Ready to Build lane on the pilot board")
  const readyCount = (await shop.listReady(boardId, ready[0]!.id)).length
  const card = process.env.PILOT_SHOPUP_TASK_ID
  const task = card ? await shop.getTask(boardId, card) : null
  if (card && !task) throw new Error("Requested pilot task was not found on the pilot board")
  const attachments = []
  for (const ref of task?.attachments ?? []) {
    const bytes = await shop.downloadAttachment(ref)
    attachments.push({ id: ref.id, bytes: bytes.length })
  }
  console.log(JSON.stringify({ boardId, statuses: board.statuses, readyCount, attachments, statusWriteProbed: false }))
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Pilot probe failed")
  process.exitCode = 1
})
