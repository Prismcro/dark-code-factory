import type { PlanResult } from "./types.ts"

const headings = ["PRD", "Architecture", "Done when", "Allowed paths"] as const

export function parsePlan(markdown: string): PlanResult {
  const bodies = new Map<string, string>()
  let current: string | null = null
  let lines: string[] = []
  const flush = () => {
    if (current) bodies.set(current, lines.join("\n").trim())
  }
  for (const line of markdown.split("\n")) {
    const match = /^#{1,6} (.+)$/.exec(line)
    const title = match?.[1]
    if (title && headings.includes(title as (typeof headings)[number])) {
      flush()
      current = title
      lines = []
      continue
    }
    if (current) lines.push(line)
  }
  flush()
  return {
    ok: true,
    plan: {
      prd: bodies.get("PRD") ?? "",
      architecture: bodies.get("Architecture") ?? "",
      doneWhen: bodies.get("Done when") ?? "",
      allowedPaths: bodies.get("Allowed paths") ?? "",
    },
  }
}
