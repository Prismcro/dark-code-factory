import { parsePilotPlan } from "./build.ts"
import { sameCandidate } from "./run-api.ts"
import type { CandidateIdentity } from "./run-api.ts"

export type PilotPull = { number: number; url: string; branch: string; base: string; state: string; headSha: string }
type PublishInput = {
  actual: CandidateIdentity; verified: CandidateIdentity; architecture: string; checks: string[]; branch: string; base: string
}

export async function publishCandidate(input: PublishInput, ports: {
  paths(patterns: string[]): Promise<boolean>
  inspectBranch(): Promise<string | null>
  push(): Promise<void>
  findPullRequest(): Promise<PilotPull | null>
  beforeOpen?(): Promise<void>
  openPullRequest(): Promise<PilotPull>
  afterOpen?(pr: PilotPull): Promise<void>
}): Promise<PilotPull> {
  const plan = parsePilotPlan(input.architecture, input.checks)
  if (!sameCandidate(input.verified, input.actual) || !plan.ok || !await ports.paths(plan.plan.paths)) {
    throw new Error("Publish path or candidate gate failed")
  }
  const remote = await ports.inspectBranch()
  if (remote && remote !== input.actual.headSha) throw new Error("Publish branch conflict")
  if (!remote) await ports.push()
  let pr = await ports.findPullRequest()
  if (!pr) {
    await ports.beforeOpen?.()
    pr = await ports.openPullRequest()
  }
  if (pr.headSha !== input.actual.headSha || pr.branch !== input.branch || pr.base !== input.base || pr.state !== "open") {
    throw new Error("Publish pull request conflict")
  }
  await ports.afterOpen?.(pr)
  return pr
}
