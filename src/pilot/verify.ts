import { parseHoldoutLines, validateHoldoutCommands } from "../holdout/commands.ts"
import { parsePilotPlan } from "./build.ts"
import type { Check } from "./build.ts"
import { sameCandidate } from "./run-api.ts"
import type { CandidateIdentity } from "./run-api.ts"

export async function verifyCandidate(input: {
  actual: CandidateIdentity; expected: CandidateIdentity; architecture: string; checks: string[]; holdout: string
}, ports: {
  paths(patterns: string[]): Promise<boolean>
  holdout(checks: Check[]): Promise<boolean>
  report(ok: boolean, candidate?: CandidateIdentity): Promise<void>
}): Promise<boolean> {
  const plan = parsePilotPlan(input.architecture, input.checks)
  let passed = false
  if (sameCandidate(input.expected, input.actual) && plan.ok) {
    try {
      if (await ports.paths(plan.plan.paths)) {
        // The input is the Worker-validated private snapshot, not target output.
        const lines = parseHoldoutLines(input.holdout)
        const parsed = validateHoldoutCommands(lines, lines)
        if (parsed.ok) passed = parsed.checks.length ? await ports.holdout(parsed.checks) : true
      }
    } catch { passed = false }
  }
  await ports.report(passed, passed ? input.actual : undefined)
  return passed
}
