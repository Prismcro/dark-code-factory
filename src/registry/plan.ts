import type { TicketFiles, TicketRole } from "./types.ts"

export function matchTicketFiles(names: readonly string[]): TicketFiles {
  const spec: string[] = []
  const architecture: string[] = []
  const holdout: string[] = []
  for (const name of names) {
    const role = roleOf(name)
    if (role === "spec") spec.push(name)
    if (role === "architecture") architecture.push(name)
    if (role === "holdout") holdout.push(name)
  }
  const files: TicketRole[] = []
  if (spec.length !== 1) files.push("spec")
  if (architecture.length !== 1) files.push("architecture")
  if (holdout.length > 1) files.push("holdout")
  const specName = spec[0]
  const architectureName = architecture[0]
  if (files.length > 0 || specName === undefined || architectureName === undefined) {
    return { status: "unavailable", files }
  }
  return {
    status: "ok",
    spec: specName,
    architecture: architectureName,
    holdout: holdout[0] ?? null,
  }
}

function roleOf(name: string): TicketRole | null {
  if (!name.toLowerCase().endsWith(".md")) return null
  const lower = name.toLowerCase()
  const spec = lower.includes("spec")
  const plan = lower.includes("plan")
  const holdout = lower.includes("holdout")
  if (spec && !plan) return "spec"
  if (plan && !spec) return "architecture"
  if (holdout && !spec && !plan) return "holdout"
  return null
}
