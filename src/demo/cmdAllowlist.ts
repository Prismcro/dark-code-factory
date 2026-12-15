/** Only these exact commands may run from Issue `cmd:` lines (plus default npm test). */
const ALLOWED = new Set(["npm test", "npm run test", "node --test"])

export function pickTestCommand(cmds: string[]): string {
  for (const c of cmds) {
    const t = c.trim()
    if (ALLOWED.has(t)) return t
  }
  return "npm test"
}

export function assertCmdAllowed(cmd: string): boolean {
  return ALLOWED.has(cmd.trim())
}
