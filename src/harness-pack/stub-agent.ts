import { writeFileSync, mkdirSync } from "node:fs"
import { join } from "node:path"
import type { TaskExpect } from "./expect.ts"

/** Deterministic stub: no LLM. Writes a marker the verifier reads. */
export function runStubAgent(taskDir: string, expect: TaskExpect): void {
  const envDir = join(taskDir, "environment")
  mkdirSync(envDir, { recursive: true })
  const marker = expect === "pass" ? "good" : "plausible-wrong"
  writeFileSync(join(envDir, "MARKER"), `${marker}\n`, "utf8")
}
