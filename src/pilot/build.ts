import { validateHoldoutCommands } from "../holdout/commands.ts"
import type { CommandHoldoutCheck, HttpHoldoutCheck } from "../holdout/commands.ts"
import { validPathPattern } from "./path-gate.ts"
import type { CandidateIdentity } from "./run-api.ts"
import type { RunState } from "./run-store.ts"

export type Check = CommandHoldoutCheck | HttpHoldoutCheck
export type Plan = { paths: string[]; done: Check[] }
export type PlanGap = "missing-done-when" | "missing-allowed-paths" | "contradictory-architecture"
type Result = { ok: boolean; output: string }

function section(markdown: string, title: string): string[] {
  let level = 0
  let fence: string | null = null
  const result: string[] = []
  for (const raw of markdown.split(/\r?\n/)) {
    const line = raw.trim()
    const marker = /^(?:`{3,}|~{3,})/.exec(line)?.[0]
    if (marker) {
      if (!fence) fence = marker
      else if (marker[0] === fence[0] && marker.length >= fence.length) fence = null
      continue
    }
    if (fence) continue
    const h = /^(#{1,6})\s+(.+)$/.exec(line)
    if (!level) {
      if (h?.[2]?.toLowerCase() === title.toLowerCase()) level = h[1]!.length
    } else {
      if (h && h[1]!.length <= level) break
      if (line && !h) result.push(line.replace(/^[-*]\s+/, "").replace(/^`(.*)`$/, "$1"))
    }
  }
  return result
}

export function parsePilotPlan(markdown: string, checks: string[]): { ok: true; plan: Plan } | { ok: false; category: PlanGap } {
  const paths = section(markdown, "Allowed paths")
  if (!paths.length || paths.some((path) => !validPathPattern(path))) return { ok: false, category: "missing-allowed-paths" }
  const done = validateHoldoutCommands(section(markdown, "Done when"), checks)
  if (!done.ok || !done.checks.length) return { ok: false, category: "missing-done-when" }
  return { ok: true, plan: { paths, done: done.checks } }
}

type Report = { retry?: true; stop?: string; category?: PlanGap; candidate?: CandidateIdentity; tokens?: number }
type BuildPorts = {
  report(stage: RunState, next: RunState, detail?: Report): Promise<void>
  write(input: { spec: string; architecture: string; plan: Plan; failure: string }): Promise<Result & { tokens: number }>
  gate(paths: string[]): Promise<Result>
  withTarget<T>(use: (runtime: { visible(checks: Check[]): Promise<Result>; holdout(): Promise<Result> }) => Promise<T>): Promise<T>
  review(input: { spec: string; architecture: string; results: string }): Promise<{
    approved: boolean; output: string; tokens: number; category?: PlanGap
  }>
  diagnose(input: { spec: string; architecture: string; category: PlanGap }): Promise<{ category?: PlanGap; tokens: number }>
  bundle(): Promise<CandidateIdentity>
}

export async function buildCandidate(input: { spec: string; architecture: string; checks: string[]; cap: number }, ports: BuildPorts) {
  let stage: RunState = "CODE_GEN"
  let tokens = 0
  let failure = ""
  const content = { spec: input.spec, architecture: input.architecture }
  const send = async (next: RunState, detail: Report = {}) => {
    await ports.report(stage, next, { ...detail, tokens })
    stage = next
  }
  const usage = async (used: number) => {
    if (!Number.isSafeInteger(used) || used < 0) throw new Error("Unusable provider token usage")
    tokens += used
    if (tokens > input.cap) {
      await send(stage, { stop: "token_cap" })
      return false
    }
    await send(stage)
    return true
  }
  const requested = parsePilotPlan(input.architecture, input.checks)
  for (let attempt = 0; attempt <= 3; attempt++) {
    if (!requested.ok) {
      await send("CODE_REVIEW")
      const diagnosis = await ports.diagnose({ ...content, category: requested.category })
      if (!Number.isSafeInteger(diagnosis.tokens) || diagnosis.tokens < 0) throw new Error("Unusable provider token usage")
      tokens += diagnosis.tokens
      if (tokens > input.cap) {
        await send(stage, { stop: "token_cap" })
        return "token_cap"
      }
      if (diagnosis.category) {
        await send(stage, { stop: "architecture_return", category: diagnosis.category })
        return "architecture_return"
      }
      failure = "Required plan field could not be interpreted"
    } else {
      const written = await ports.write({ ...content, plan: requested.plan, failure })
      if (!await usage(written.tokens)) return "token_cap"
      const scoped = written.ok ? await ports.gate(requested.plan.paths) : written
      if (!scoped.ok) failure = scoped.output
      else {
        await send("DYNAMIC_ENV")
        let results: Result
        try {
          results = await ports.withTarget(async (runtime) => {
            await send("TEST")
            const visible = await runtime.visible(requested.plan.done)
            if (!visible.ok) return visible
            await send("HOLDOUT")
            const holdout = await runtime.holdout()
            return holdout.ok ? { ok: true, output: `${visible.output}\n${holdout.output}` } : holdout
          })
        } catch {
          results = { ok: false, output: "Target environment or test execution failed" }
        }
        if (!results.ok) failure = results.output
        else {
          await send("CODE_REVIEW")
          const review = await ports.review({ ...content, results: results.output })
          if (!await usage(review.tokens)) return "token_cap"
          if (review.category) {
            await send(stage, { stop: "architecture_return", category: review.category })
            return "architecture_return"
          }
          if (review.approved) {
            await send("VERIFY", { candidate: await ports.bundle() })
            return "verify"
          }
          failure = review.output
        }
      }
    }
    if (attempt === 3) {
      await send(stage, { stop: "execution_retries_exhausted" })
      return "execution_retries_exhausted"
    }
    await send("CODE_GEN", { retry: true })
  }
  throw new Error("Unreachable pilot retry")
}
