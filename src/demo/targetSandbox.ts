import { execFileSync, spawnSync } from "node:child_process"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"

const UNSAFE = new Set([".git", "node_modules"])

function copyTreeFiltered(src: string, dest: string): void {
  fs.mkdirSync(dest, { recursive: true })
  for (const name of fs.readdirSync(src)) {
    if (UNSAFE.has(name)) continue
    const from = path.join(src, name)
    const to = path.join(dest, name)
    const st = fs.lstatSync(from)
    if (st.isSymbolicLink()) {
      throw new Error(`refused symlink in target tree: ${name}`)
    }
    if (st.isDirectory()) copyTreeFiltered(from, to)
    else fs.copyFileSync(from, to)
  }
}

export type SandboxRunner = (stageDir: string, command: string) => { ok: boolean; output: string }

function defaultDockerRunner(stageDir: string, command: string): { ok: boolean; output: string } {
  const image = process.env.VERTEX_SANDBOX_IMAGE ?? "node:22-bookworm-slim"
  const res = spawnSync(
    "docker",
    [
      "run",
      "--rm",
      "--network",
      "none",
      "--read-only",
      "--tmpfs",
      "/tmp:rw,noexec,nosuid,size=64m",
      "-v",
      `${stageDir}:/work:rw`,
      "-w",
      "/work",
      "-u",
      `${process.getuid?.() ?? 1000}:${process.getgid?.() ?? 1000}`,
      "--env",
      "NODE_ENV=test",
      "--env",
      "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
      image,
      "bash",
      "-lc",
      command,
    ],
    { encoding: "utf8" },
  )
  const output = `${res.stdout ?? ""}${res.stderr ?? ""}`
  return { ok: res.status === 0, output }
}

export function createTargetSandbox(runner: SandboxRunner = defaultDockerRunner) {
  return (worktree: string, command: string): { ok: boolean; output: string } => {
    const stageRoot = fs.mkdtempSync(path.join(os.tmpdir(), "dcf-sandbox-"))
    try {
      copyTreeFiltered(worktree, stageRoot)
      return runner(stageRoot, command)
    } catch (e) {
      return {
        ok: false,
        output: e instanceof Error ? e.message : String(e),
      }
    } finally {
      fs.rmSync(stageRoot, { recursive: true, force: true })
    }
  }
}

export function runTargetTestsInSandbox(
  worktree: string,
  command: string,
  runner?: SandboxRunner,
): { ok: boolean; output: string } {
  return createTargetSandbox(runner)(worktree, command)
}

/** Host execution only for explicit offline/unit paths — not Vertex live. */
export function runTargetTestsOnHost(worktree: string, command: string): { ok: boolean; output: string } {
  const cleanEnv = {
    PATH: process.env.PATH ?? "",
    HOME: process.env.HOME ?? "",
    TMPDIR: process.env.TMPDIR ?? "/tmp",
    NODE_ENV: "test",
  }
  try {
    const output = execFileSync("bash", ["-lc", command], {
      cwd: worktree,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      env: cleanEnv,
    })
    return { ok: true, output }
  } catch (e) {
    const err = e as { stdout?: string; stderr?: string; message?: string }
    return {
      ok: false,
      output: `${err.stdout ?? ""}${err.stderr ?? ""}${err.message ?? ""}`,
    }
  }
}