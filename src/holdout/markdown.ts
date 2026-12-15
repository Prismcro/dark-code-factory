export function extractHoldoutWhen(architectureMarkdown: string): string | null {
  const range = holdoutRange(architectureMarkdown)
  if (!range) return null
  const body = architectureMarkdown.slice(range.bodyStart, range.end).trim()
  return body === "" ? null : body
}

export function stripHoldoutWhen(architectureMarkdown: string): string {
  const range = holdoutRange(architectureMarkdown)
  if (!range) return architectureMarkdown
  const before = architectureMarkdown.slice(0, range.headingStart)
  const after = architectureMarkdown.slice(range.end)
  return `${before}${after}`.replace(/\n{3,}/g, "\n\n").trimEnd()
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

function holdoutRange(
  markdown: string,
): { headingStart: number; bodyStart: number; end: number } | null {
  const lines = markdown.split(/(?<=\n)/)
  let offset = 0
  let headingStart = -1
  let bodyStart = -1
  for (const line of lines) {
    if (headingStart < 0 && /^#{1,6} Holdout when\s*$/.test(line.replace(/\n$/, ""))) {
      headingStart = offset
      bodyStart = offset + line.length
    } else if (headingStart >= 0 && /^#{1,6} /.test(line)) {
      return { headingStart, bodyStart, end: offset }
    }
    offset += line.length
  }
  if (headingStart < 0 || bodyStart < 0) return null
  return { headingStart, bodyStart, end: markdown.length }
}
