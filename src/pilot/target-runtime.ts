import { execFile } from "node:child_process"
import { randomUUID } from "node:crypto"
import { promisify } from "node:util"
import type { RunBlock } from "../registry/types.ts"
import type { Check } from "./build.ts"

const exec = promisify(execFile)
const image = "node:22-bookworm-slim"
const limits = ["--cap-drop=ALL", "--security-opt=no-new-privileges", "--pids-limit=128", "--memory=1g", "--cpus=1"]
const httpCheck = `
const path = process.argv[1]
const url = new URL(path, "http://pilot-app:3000")
if (url.origin !== "http://pilot-app:3000") process.exit(1)
fetch(url, {redirect:"error", signal:AbortSignal.timeout(3000)}).then(async response => {
  await response.body?.cancel()
  process.exit(response.ok ? 0 : 1)
}).catch(() => process.exit(1))
`

async function docker(args: string[], timeout = 60_000): Promise<string> {
  return (await exec("docker", args, { timeout, maxBuffer: 256 * 1024 })).stdout.trim()
}

export async function withPilotTarget<T>(target: string, trustedChecks: string, run: RunBlock,
  use: (check: (check: Check, independent: boolean) => Promise<boolean>) => Promise<T>): Promise<T> {
  const name = `dcf-${randomUUID()}`
  const network = `${name}-net`
  const serviceNames: string[] = []
  async function check(value: Check, independent: boolean) {
    try {
      if (value.kind === "http") {
        await docker(["run", "--rm", "--network", network, ...limits, "--read-only", image,
          "node", "-e", httpCheck, value.path], 15_000)
      } else if (independent) {
        await docker(["run", "--rm", "--network", network, ...limits, "--read-only",
          "-e", "PILOT_TARGET_URL=http://pilot-app:3000", "-v", `${trustedChecks}:/checks:ro`, "-w", "/checks",
          image, "sh", "-ec", value.command])
      } else {
        await docker(["exec", name, "sh", "-ec", value.command])
      }
      return true
    } catch { return false }
  }
  try {
    const env = Object.entries(run.env).flatMap(([key, value]) => {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key) || key === "NODE_OPTIONS" || key === "BASH_ENV" || key === "ENV") {
        throw new Error("Unsafe registry environment key")
      }
      return ["-e", `${key}=${value}`]
    })
    await docker(["network", "create", "--internal", network])
    for (const [index, service] of run.services.entries()) {
      if (!/^[a-zA-Z0-9][a-zA-Z0-9.:/_@-]*$/.test(service)) throw new Error("Invalid backing service image")
      const serviceName = `${name}-service-${index + 1}`
      serviceNames.push(serviceName)
      await docker(["run", "-d", "--name", serviceName, "--network", network, "--network-alias", `service-${index + 1}`,
        ...limits, ...env, service])
    }
    // The target receives only the exported checkout and registry env. In
    // particular it cannot access the host filesystem, Docker socket, check
    // directory, GitHub/Worker tokens, or the provider environment.
    await docker(["run", "-d", "--name", name, "--network", network, "--network-alias", "pilot-app", ...limits,
      "--read-only", "--tmpfs", "/tmp:rw,nosuid,nodev,size=128m", "-e", "HOME=/tmp", "-e", "PORT=3000", ...env,
      "--user", `${process.getuid?.() ?? 1000}:${process.getgid?.() ?? 1000}`, "-v", `${target}:/app`, "-w", "/app",
      image, "sh", "-ec", `${run.setup}\n${run.boot}`])
    const end = Date.now() + Math.min(run.ready.timeout_seconds, 300) * 1000
    for (;;) {
      if (await check({ kind: "http", path: run.ready.path }, true)) break
      if (Date.now() >= end || await docker(["inspect", "-f", "{{.State.Running}}", name]) !== "true") {
        throw new Error("Pilot target did not become ready")
      }
      await new Promise((resolve) => setTimeout(resolve, 750))
    }
    return await use(check)
  } finally {
    await docker(["rm", "-f", name, ...serviceNames]).catch(() => undefined)
    await docker(["network", "rm", network]).catch(() => undefined)
  }
}
