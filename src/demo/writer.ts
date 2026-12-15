import type { ParsedIssue } from "./parseIssue.ts"
import type { ChatMessage } from "./provider.ts"

export function extractDiffs(modelText: string): string[] {
  const diffs: string[] = []
  const re = /```(?:diff|patch)\n([\s\S]*?)```/gi
  let m: RegExpExecArray | null
  while ((m = re.exec(modelText)) !== null) {
    const body = m[1]?.trim()
    if (body) diffs.push(body.endsWith("\n") ? body : body + "\n")
  }
  if (diffs.length === 0 && modelText.includes("diff --git")) {
    diffs.push(modelText.trim() + "\n")
  }
  return diffs
}

export function buildWriterMessages(
  issue: ParsedIssue,
  treeListing: string,
  issueBody?: string,
): { system: string; messages: ChatMessage[] } {
  const system =
    "You are a code writer. Reply with one or more unified diffs in fenced ```diff blocks. " +
    "Only change paths under Allowed paths. Do not include explanations outside fences."
  const messages: ChatMessage[] = [
    {
      role: "user",
      content: [
        issueBody ? `Issue body:\n${issueBody}` : "",
        `Done when: ${issue.doneWhen}`,
        `Allowed paths: ${issue.allowedPaths.join(", ")}`,
        issue.cmds.length ? `Commands: ${issue.cmds.join("; ")}` : "",
        "Tree:",
        treeListing,
        "Emit a unified diff that implements Done when.",
      ]
        .filter(Boolean)
        .join("\n\n"),
    },
  ]
  return { system, messages }
}
