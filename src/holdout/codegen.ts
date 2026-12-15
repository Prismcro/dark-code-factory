import { stripHoldoutWhen } from "./markdown.ts"

export function prepareCodeGenArchitecture(architectureMarkdown: string): string {
  return stripHoldoutWhen(architectureMarkdown)
}