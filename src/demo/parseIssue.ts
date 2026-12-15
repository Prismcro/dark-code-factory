export type ParsedIssue = {
  doneWhen: string
  allowedPaths: string[]
  cmds: string[]
}

export type ParseIssueResult =
  | { ok: true } & ParsedIssue
  | { ok: false; reason: string }

const DEFAULT_ALLOWED = ["src/**", "test/**", "README.md"]

export function parseIssueBody(body: string): ParseIssueResult {
  const text = body ?? ""
  const doneWhen = extractDoneWhen(text)
  if (!doneWhen) {
    return { ok: false, reason: "missing Done when" }
  }
  const allowedPaths = extractAllowedPaths(text) ?? DEFAULT_ALLOWED
  const cmds = extractCmds(text)
  return { ok: true, doneWhen, allowedPaths, cmds }
}

function extractDoneWhen(text: string): string | null {
  const bold = text.match(/\*\*Done when:\*\*\s*(.+)/i)
  if (bold?.[1]?.trim()) return bold[1].trim()
  const plain = text.match(/^Done when:\s*(.+)$/im)
  if (plain?.[1]?.trim()) return plain[1].trim()
  return null
}

function extractAllowedPaths(text: string): string[] | null {
  const line = text.match(/^Allowed paths:\s*(.+)$/im)
  if (!line?.[1]?.trim()) return null
  return line[1]
    .split(",")
    .map((p) => p.trim())
    .filter(Boolean)
}

function extractCmds(text: string): string[] {
  const cmds: string[] = []
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^cmd:\s*(.+)$/i)
    if (m?.[1]?.trim()) cmds.push(m[1].trim())
  }
  return cmds
}
