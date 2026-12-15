export function extractHoldoutWhen(architectureMarkdown: string): string | null {
  const range = firstHoldoutRange(architectureMarkdown)
  if (!range) return null
  const body = architectureMarkdown.slice(range.bodyStart, range.end).trim()
  return body === "" ? null : body
}

export function stripHoldoutWhen(architectureMarkdown: string): string {
  let text = architectureMarkdown
  for (;;) {
    const range = firstHoldoutRange(text)
    if (!range) break
    const before = text.slice(0, range.headingStart)
    const after = text.slice(range.end)
    text = `${before}${after}`
  }
  return text.replace(/\n{3,}/g, "\n\n").trimEnd()
}

export function resolveHoldoutMarkdown(input: {
  attachment: string | null
  architectureMarkdown: string
}): { source: "attachment" | "heading" | "none"; markdown: string; ignoredHeading: boolean } {
  const heading = extractHoldoutWhen(input.architectureMarkdown)
  if (input.attachment !== null) {
    return {
      source: "attachment",
      markdown: input.attachment,
      ignoredHeading: heading !== null,
    }
  }
  if (heading !== null) {
    return { source: "heading", markdown: heading, ignoredHeading: false }
  }
  return { source: "none", markdown: "", ignoredHeading: false }
}

function firstHoldoutRange(
  markdown: string,
): { headingStart: number; bodyStart: number; end: number } | null {
  const lines = splitKeepingNewlines(markdown)
  let offset = 0
  let inFence = false
  let headingStart = -1
  let bodyStart = -1
  let headingLevel = 0
  for (const line of lines) {
    const content = line.replace(/\n$/, "")
    if (/^```/.test(content)) {
      inFence = !inFence
      offset += line.length
      continue
    }
    if (!inFence) {
      const holdout = /^(#{1,6}) Holdout when\s*$/.exec(content)
      if (headingStart < 0 && holdout) {
        headingStart = offset
        bodyStart = offset + line.length
        headingLevel = holdout[1]!.length
      } else if (headingStart >= 0) {
        const next = /^(#{1,6}) /.exec(content)
        if (next && next[1]!.length <= headingLevel) {
          return { headingStart, bodyStart, end: offset }
        }
      }
    }
    offset += line.length
  }
  if (headingStart < 0 || bodyStart < 0) return null
  return { headingStart, bodyStart, end: markdown.length }
}

function splitKeepingNewlines(markdown: string): string[] {
  if (markdown === "") return []
  return markdown.split(/(?<=\n)/)
}
