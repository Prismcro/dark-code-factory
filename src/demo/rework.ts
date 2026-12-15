import type { ChatMessage } from "./provider.ts"

export function buildReworkMessages(opts: {
  issueBody: string
  diff: string
  reviewBody: string
}): { system: string; messages: ChatMessage[] } {
  const system =
    "You are fixing a pull request after code review. Use only the review feedback, current diff, and Issue plan. " +
    "Reply with unified diffs in ```diff fences. Do not invent a prior writer transcript."
  return {
    system,
    messages: [
      {
        role: "user",
        content: [
          "Issue / plan:",
          opts.issueBody,
          "Current diff:",
          opts.diff,
          "Review feedback:",
          opts.reviewBody,
          "Emit a unified diff that addresses the review.",
        ].join("\n\n"),
      },
    ],
  }
}
