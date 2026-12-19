import { execFileSync } from "node:child_process"
import { posix } from "node:path"

export function validPathPattern(pattern: string): boolean {
  return pattern.length > 0 && !pattern.startsWith("/") && !/[\0\\\r\n]/.test(pattern) &&
    pattern.split("/").every((part) => part !== "" && part !== "." && part !== ".." && part !== ".git")
}

export function pathsRejected(files: readonly string[], patterns: readonly string[]): string[] {
  if (!patterns.length || patterns.some((pattern) => !validPathPattern(pattern))) return [...files]
  return files.filter((file) => !validPathPattern(file) || !patterns.some((pattern) => posix.matchesGlob(file, pattern)))
}

export function checkPaths(repo: string, base: string, head: string, patterns: readonly string[]) {
  if (![base, head].every((sha) => /^[a-f0-9]{40}$/.test(sha))) throw new Error("Invalid pilot diff identity")
  const changed = execFileSync("git", ["diff", "--name-only", "--no-renames", "-z", `${base}...${head}`, "--"], {
    cwd: repo, encoding: "utf8", maxBuffer: 8 * 1024 * 1024,
  }).split("\0").filter(Boolean)
  const denied = pathsRejected(changed, patterns)
  return { ok: changed.length > 0 && denied.length === 0, output: changed.length === 0
    ? "No target change" : denied.length ? `Paths rejected: ${JSON.stringify(denied)}` : "Paths allowed" }
}
