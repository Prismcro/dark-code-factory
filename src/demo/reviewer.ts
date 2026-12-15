import type { ChatMessage } from "./provider.ts"

export type ReviewDecision = {
  event: "APPROVE" | "REQUEST_CHANGES"
  body: string
}

export function parseReviewDecision(text: string): ReviewDecision {
  const approve = /DECISION:\s*APPROVE\b/i.test(text)
  const changes = /DECISION:\s*REQUEST_CHANGES\b/i.test(text)
  if (approve && !changes) {
    return { event: "APPROVE", body: text.trim() }
  }
  if (changes) {
    return { event: "REQUEST_CHANGES", body: text.trim() }
  }
  return { event: "REQUEST_CHANGES", body: text.trim() || "DECISION: REQUEST_CHANGES (unparseable)" }
}

export function buildReviewerMessages(opts: {
  issueBody: string
  diff: string
  testOutput: string
}): { system: string; messages: ChatMessage[] } {
  const system =
    "You are a code reviewer with a fresh context. You must not assume a writer transcript exists. " +
    "Read the Issue plan, the diff, and test output. End with exactly one line: DECISION: APPROVE or DECISION: REQUEST_CHANGES."
  return {
    system,
    messages: [
      {
        role: "user",
        content: [
          "Issue / plan:",
          opts.issueBody,
          "Diff:",
          opts.diff,
          "Test output:",
          opts.testOutput,
        ].join("\n\n"),
      },
    ],
  }
}
