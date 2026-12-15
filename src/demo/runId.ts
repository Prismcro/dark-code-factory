import { randomBytes } from "node:crypto"

export function newRunId(): string {
  return randomBytes(4).toString("hex")
}

export function branchName(issueNumber: number, runId: string): string {
  return `dcf/${issueNumber}/${runId}`
}
