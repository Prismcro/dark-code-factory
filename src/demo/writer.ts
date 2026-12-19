import type { ChatMessage } from "./provider.ts"

export type WriterTask = {
  description: string
  doneWhen: string
  allowedPaths: string[]
  cmds: string[]
}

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
  task: WriterTask,
  treeListing: string,
): { system: string; messages: ChatMessage[] } {
  const system =
    "You are a code writer. Reply with one or more unified diffs in fenced ```diff blocks. " +
    "Only change paths under Allowed paths. Do not include explanations outside fences."
  const messages: ChatMessage[] = [
    {
      role: "user",
      content: [
        `Task: ${task.description}`,
        `Done when: ${task.doneWhen}`,
        `Allowed paths: ${task.allowedPaths.join(", ")}`,
        task.cmds.length ? `Commands: ${task.cmds.join("; ")}` : "",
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