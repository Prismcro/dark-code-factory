export type SmokeRunEvidence = {
  environment: string
  projectId: string
  ref: string
  smokeRunId: string
  workflow: string
  conclusion: string
}

export function assertSmokeRunEvidence(ev: SmokeRunEvidence): void {
  if (ev.workflow !== "vertex-smoke") {
    throw new Error(`activate refused: smoke evidence workflow must be vertex-smoke (got ${ev.workflow})`)
  }
  if (ev.conclusion !== "success") {
    throw new Error(`activate refused: smoke run ${ev.smokeRunId} did not succeed`)
  }
  if (!ev.ref?.trim() || !ev.smokeRunId?.trim()) {
    throw new Error("activate refused: smoke evidence missing ref or run id")
  }
}