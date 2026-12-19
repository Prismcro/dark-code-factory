import { createShopUp } from "../src/pilot/shopup.ts"

function requireEnv(name: string): string {
  const value = process.env[name]
  if (!value) throw new Error(`Missing ${name}`)
  return value
}

async function main() {
  if (process.argv[2] !== "shopup") throw new Error("Usage: pilot-probe.ts shopup")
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
