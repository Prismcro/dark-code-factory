import { gunzipSync } from "node:zlib"
import { prepareCodeGenArchitecture } from "../holdout/codegen.ts"
import { validateHoldoutCommands } from "../holdout/commands.ts"
import { resolveHoldoutMarkdown } from "../holdout/markdown.ts"
import { matchTicketFiles } from "../registry/plan.ts"
import type { AcceptedProject, TicketRole } from "../registry/types.ts"
import { SupabaseResponseError } from "./run-store.ts"
import type { ClaimLease, createSupabase } from "./run-store.ts"
import type { AttachmentRef, ShopUpTask } from "./shopup.ts"

export type SnapshotReservation = {
  version: number
  spec: AttachmentRef
  architecture: AttachmentRef
  holdout: AttachmentRef | null
  gzip: AttachmentRef | null
}
export type SnapshotRefs = {
  version: number; spec: string; architecture: string; originalArchitecture: string
  holdout: string | null; gzip: string | null; ignoredHeading: boolean
}
export type SnapshotResult = { ok: true; refs: SnapshotRefs } |
  { ok: false; fault: { code: "files_unavailable"; files: TicketRole[] } }

const unavailable = (files: TicketRole[]): SnapshotResult => ({ ok: false, fault: { code: "files_unavailable", files } })
const encode = (value: string) => new TextEncoder().encode(value)

type SnapshotPorts = {
  saved(lease: ClaimLease): Promise<SnapshotRefs | null>
  reserve(lease: ClaimLease, reservation: Omit<SnapshotReservation, "version"> | null): Promise<SnapshotReservation | null>
  complete(lease: ClaimLease, refs: SnapshotRefs): Promise<boolean>
  download(ref: AttachmentRef): Promise<Uint8Array>
  put(key: string, value: Uint8Array): Promise<void>
  get(key: string): Promise<Uint8Array | null>
}

export function createSnapshotter(ports: SnapshotPorts) {
  return async function freezeSnapshot(lease: ClaimLease, task: ShopUpTask, project: AcceptedProject): Promise<SnapshotResult> {
    const saved = await ports.saved(lease)
    if (saved) return { ok: true, refs: saved }
    const files = matchTicketFiles(task.attachments.map(({ name }) => name))
    const ref = (name: string) => task.attachments.find((attachment) => attachment.name === name)!
    const gzip = task.attachments.filter(({ name }) => name.toLowerCase().endsWith(".gz"))
    const proposed = files.status === "ok" ? {
      spec: ref(files.spec), architecture: ref(files.architecture), holdout: files.holdout ? ref(files.holdout) : null,
      gzip: gzip.length === 1 ? gzip[0]! : null,
    } : null
    const reservation = await ports.reserve(lease, proposed)
    if (!reservation && files.status === "unavailable") return unavailable(files.files)
    if (!reservation) throw new Error("Lost pilot claim while reserving snapshot")
    const prefix = `${task.id}/${reservation.version}`
    const spec = `${prefix}/spec.md`
    const originalArchitecture = `${prefix}/architecture-original.md`
    const architecture = `${prefix}/architecture.md`
    const rawHoldout = `${prefix}/holdout-attachment.md`
    const gzipKey = `${prefix}/handoff.gz`

    async function read(key: string, attachment: AttachmentRef): Promise<Uint8Array | null> {
      const stored = await ports.get(key)
      if (stored) return stored
      return ports.download(attachment).catch(() => null)
    }

    const [specBytes, planBytes, holdoutBytes, gzipBytes] = await Promise.all([
      read(spec, reservation.spec),
      read(originalArchitecture, reservation.architecture),
      reservation.holdout ? read(rawHoldout, reservation.holdout) : null,
      reservation.gzip ? read(gzipKey, reservation.gzip) : null,
    ])
    function markdown(bytes: Uint8Array | null): string | null {
      if (!bytes) return null
      try { return new TextDecoder("utf-8", { fatal: true }).decode(bytes) } catch { return null }
    }
    const specText = markdown(specBytes)
    const planText = markdown(planBytes)
    const holdoutText = markdown(holdoutBytes)
    const unreadable: TicketRole[] = []
    if (specText === null) unreadable.push("spec")
    if (planText === null) unreadable.push("architecture")
    if (reservation.holdout && holdoutText === null) unreadable.push("holdout")
    if (unreadable.length) return unavailable(unreadable)
    const checks = resolveHoldoutMarkdown({ attachment: holdoutText, architectureMarkdown: planText! })
    const lines = checks.markdown.split(/\r?\n/).map((line) => line.trim()).filter(Boolean)
    if (!validateHoldoutCommands(lines, project.run.holdout_checks).ok) return unavailable(["holdout"])

    let usableGzip = false
    if (gzipBytes) {
      try {
        gunzipSync(gzipBytes, { maxOutputLength: 32 * 1024 * 1024 })
        usableGzip = true
      } catch {
        // Optional gzip: invalid or oversized contents do not block intake.
      }
    }
    const holdout = lines.length ? `${prefix}/holdout.md` : null
    await ports.put(spec, specBytes!)
    await ports.put(originalArchitecture, planBytes!)
    if (holdoutBytes) await ports.put(rawHoldout, holdoutBytes)
    if (usableGzip) await ports.put(gzipKey, gzipBytes!)
    await ports.put(architecture, encode(prepareCodeGenArchitecture(planText!)))
    if (holdout) await ports.put(holdout, encode(lines.join("\n")))
    const refs = {
      version: reservation.version, spec, architecture, originalArchitecture, holdout,
      gzip: usableGzip ? gzipKey : null, ignoredHeading: checks.ignoredHeading,
    }
    if (!await ports.complete(lease, refs)) throw new Error("Lost pilot claim while committing snapshot")
    return { ok: true, refs }
  }
}

export function createSnapshotStorage(request: ReturnType<typeof createSupabase>) {
  function path(key: string) {
    if (!/^[1-9]\d*\/[1-9]\d*\/[a-z.-]+$/.test(key)) throw new Error("Invalid pilot snapshot key")
    return `/storage/v1/object/dcf-pilot/${key}`
  }
  async function get(key: string): Promise<Uint8Array | null> {
    try { return new Uint8Array(await (await request(path(key))).arrayBuffer()) }
    catch (error) {
      if (error instanceof SupabaseResponseError && error.status === 404) return null
      throw error
    }
  }
  return {
    get,
    async put(key: string, bytes: Uint8Array) {
      const existing = await get(key)
      if (!existing) {
        await request(path(key), {
          method: "POST",
          headers: { "Content-Type": "application/octet-stream", "x-upsert": "false" },
          body: new Uint8Array(bytes),
        })
      } else if (existing.length !== bytes.length || existing.some((value, index) => value !== bytes[index])) {
        throw new Error("Conflicting immutable pilot snapshot object")
      }
    },
  }
}
