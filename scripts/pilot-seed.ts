import { createSign } from "node:crypto"
import { readFile } from "node:fs/promises"
import { basename } from "node:path"
import { pathToFileURL } from "node:url"
import { createRunStore, createSupabase } from "../src/pilot/run-store.ts"
import { createShopUp } from "../src/pilot/shopup.ts"
import { acceptProject } from "../src/registry/project.ts"
import type { Evidence, Settings } from "../src/registry/types.ts"

export function acceptPilotSeed(file: string, yaml: string, evidence: Evidence, settings: Settings) {
  const parsed = acceptProject(`projects/${file}`, yaml, evidence, settings)
  if (!parsed.ok) throw new Error(`Pilot registration refused: ${parsed.refusal.code}`)
  if (parsed.project.boardId === "103") throw new Error("Board 103 is not a pilot board")
  if (parsed.project.mergeSwitch) throw new Error("Disable merge for the pilot")
  return parsed.project
}

function required(name: string) {
  if (!process.env[name]) throw new Error(`Missing ${name}`)
  return process.env[name]!
}

async function main() {
  const [, , file, operation] = process.argv
  if (!file || (operation !== undefined && operation !== "--apply")) {
    throw new Error("Usage: pilot-seed.ts <registry-file> [--apply]")
  }
  const boardId = required("PILOT_SHOPUP_BOARD_ID")
  if (boardId === "103") throw new Error("Board 103 is not a pilot board")
  const settings = { owner: required("PILOT_FACTORY_OWNER"), factoryRepo: required("PILOT_FACTORY_REPO") }
  if (!/^[\w.-]+$/.test(settings.owner)) throw new Error("Invalid factory owner")
  const shop = createShopUp({
    origin: process.env.SHOPUP_ORIGIN ?? "https://tasks.shopup.vip",
    token: required("SHOPUP_TOKEN"),
    workspaceId: required("SHOPUP_WORKSPACE_ID"),
  })
  const board = await shop.getBoard(boardId)
  if (!board || !/^[\w.-]+$/.test(board.name)) throw new Error("Pilot board missing or invalid name")
  const now = Math.floor(Date.now() / 1000)
  const encode = (value: object) => Buffer.from(JSON.stringify(value)).toString("base64url")
  const part = `${encode({ alg: "RS256", typ: "JWT" })}.${encode({ iat: now - 60, exp: now + 540, iss: required("GITHUB_APP_ID") })}`
  const signature = createSign("RSA-SHA256").update(part).sign(required("GITHUB_APP_PRIVATE_KEY"), "base64url")
  const installation = await fetch(`https://api.github.com/repos/${settings.owner}/${board.name}/installation`, {
    headers: { Authorization: `Bearer ${part}.${signature}`, Accept: "application/vnd.github+json" },
    redirect: "error",
  })
  if (!installation.ok) throw new Error(`Pilot target App installation lookup returned ${installation.status}`)
  const project = acceptPilotSeed(basename(file), await readFile(file, "utf8"), {
    board, repo: { exists: true, appInstalled: true },
  }, settings)
  if (operation === "--apply") {
    const store = createRunStore(createSupabase({ url: required("SUPABASE_PROJECT_URL"), key: required("SUPABASE_SERVICE_ROLE_KEY") }))
    await store.seed(project)
  }
  console.log(JSON.stringify({ boardId, repo: project.repo, seedApplied: operation === "--apply" }))
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "Pilot seed failed")
    process.exitCode = 1
  })
}
