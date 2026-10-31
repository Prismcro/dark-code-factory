import type { PlanResult } from "./types.ts"

const headings = ["PRD", "Architecture", "Done when", "Allowed paths"] as const

type Heading = (typeof headings)[number]

export function parsePlan(markdown: string): PlanResult {
  const text = markdown.replace(/\r\n?/g, "\n").replace(/^\uFEFF/, "")
  const bodies = new Map<Heading, string>()
  let current: Heading | null = null
  let lines: string[] = []
  const flush = () => {
    if (current) bodies.set(current, lines.join("\n").trim())
  }
  for (const line of text.split("\n")) {
    const match = /^#{1,6} (.+)$/.exec(line)
    const title = match?.[1]
    if (!isHeading(title)) {
      if (current) lines.push(line)
      continue
    }
    if (current === title || bodies.has(title)) {
      return { ok: false, refusal: { code: "duplicate_section", section: title } }
    }
    flush()
    current = title
    lines = []
  }
  flush()
  const missing = headings.filter((title) => !bodies.get(title))
  if (missing.length > 0) return { ok: false, refusal: { code: "missing_section", sections: [...missing] } }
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

function isHeading(title: string | undefined): title is Heading {
  return headings.includes(title as Heading)
}
