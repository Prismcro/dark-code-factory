import { execFileSync } from "node:child_process"
import fs from "node:fs"
import path from "node:path"
import os from "node:os"

export type ApplyResult =
  | { ok: true; files: string[] }
  | { ok: false; reason: string }

/** Minimal glob: `**` and `*` segments; also exact file match. */
export function pathAllowed(file: string, patterns: string[]): boolean {
  const norm = file.replace(/\\/g, "/").replace(/^\.\//, "")
  if (norm.split("/").includes("..") || path.isAbsolute(norm)) return false
  return patterns.some((p) => matchGlob(norm, p.replace(/\\/g, "/")))
}

function matchGlob(file: string, pattern: string): boolean {
  if (pattern.endsWith("/**")) {
    const prefix = pattern.slice(0, -3)
    return file === prefix || file.startsWith(prefix + "/")
  }
  if (pattern.includes("*")) {
    const re = new RegExp(
      "^" +
        pattern
          .split("*")
          .map(escapeRe)
          .join(".*") +
        "$",
    )
    return re.test(file)
  }
  return file === pattern
}

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
}

export function pathsFromUnifiedDiff(diff: string): string[] {
  const files = new Set<string>()
  for (const line of diff.split(/\r?\n/)) {
    const m = line.match(/^diff --git a\/(.+) b\/(.+)$/)
    if (m) {
      files.add(m[2]!)
      continue
    }
    const plus = line.match(/^\+\+\+ b\/(.+)$/)
    if (plus && plus[1] !== "/dev/null") files.add(plus[1]!)
  }
  return [...files]
}

export function applyUnifiedDiff(
  root: string,
  diff: string,
  allowedPaths: string[],
): ApplyResult {
  const files = pathsFromUnifiedDiff(diff)
  if (files.length === 0) {
    return { ok: false, reason: "no files in diff" }
  }
  for (const f of files) {
    if (!pathAllowed(f, allowedPaths)) {
      return { ok: false, reason: `path not allowed: ${f}` }
    }
    const abs = path.join(root, f)
    if (fs.existsSync(abs) && fs.lstatSync(abs).isSymbolicLink()) {
      return { ok: false, reason: `refused symlink target: ${f}` }
    }
  }
  const patchFile = path.join(os.tmpdir(), `dcf-patch-${process.pid}-${Date.now()}.diff`)
  try {
    fs.writeFileSync(patchFile, diff.endsWith("\n") ? diff : diff + "\n")
    try {
      execFileSync("git", ["apply", "--check", patchFile], { cwd: root, stdio: "pipe" })
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e)
      return { ok: false, reason: `git apply --check failed: ${msg}` }
    }
    execFileSync("git", ["apply", patchFile], { cwd: root, stdio: "pipe" })
    return { ok: true, files }
  } finally {
    try {
      fs.unlinkSync(patchFile)
    } catch {
      /* ignore */
    }
  }
}
