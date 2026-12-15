export type HttpHoldoutCheck = { kind: "http"; path: string }
export type CommandHoldoutCheck = { kind: "command"; command: string }

export function parseHoldoutLines(markdown: string): string[] {
  const lines: string[] = []
  for (const raw of markdown.split(/\r?\n/)) {
    const line = raw.trim()
    if (line === "" || /^#{1,6}\s/.test(line)) continue
    lines.push(line)
  }
  return lines
}

export function validateHoldoutCommands(
  lines: readonly string[],
  holdoutChecks: readonly string[],
):
  | { ok: true; checks: Array<HttpHoldoutCheck | CommandHoldoutCheck> }
  | { ok: false; refusal: { code: "holdout_command_not_allowed"; line: string } } {
  const checks: Array<HttpHoldoutCheck | CommandHoldoutCheck> = []
  const allow = new Set(holdoutChecks)
  for (const line of lines) {
    const http = parseHttp(line)
    if (http) {
      checks.push(http)
      continue
    }
    if (allow.has(line)) {
      checks.push({ kind: "command", command: line })
      continue
    }
    return { ok: false, refusal: { code: "holdout_command_not_allowed", line } }
  }
  return { ok: true, checks }
}

function parseHttp(line: string): HttpHoldoutCheck | null {
  const match = /^(?:HTTP|http)\s+(\/[^\s/][^\s]*|\/)$/.exec(line)
  if (!match || match[1] === undefined) return null
  if (match[1].startsWith("//")) return null
  return { kind: "http", path: match[1] }
}
