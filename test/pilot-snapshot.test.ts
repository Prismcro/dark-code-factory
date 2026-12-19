import assert from "node:assert/strict"
import test from "node:test"
import { gzipSync } from "node:zlib"
import { createSnapshotter } from "../src/pilot/snapshot.ts"
import type { SnapshotReservation, SnapshotRefs } from "../src/pilot/snapshot.ts"

const encode = (value: string) => new TextEncoder().encode(value)
const lease = { id: "run", fence: "fence" }
const project = { boardId: "8", boardName: "pilot", repo: "owner/pilot", mergeSwitch: false, tokenCap: 200000,
  run: { setup: "npm ci", boot: "npm start", ready: { path: "/health", timeout_seconds: 30 }, env: {}, services: [], checks: [], holdout_checks: ["npm run holdout"] } }

function fixture(initial: [string, Uint8Array | null][]) {
  const refs = initial.map(([name, bytes], index) => ({ id: String(index + 1), name, taskId: "21", size: bytes?.length ?? 0 }))
  const task = { id: "21", boardId: "8", statusId: "6", attachments: refs }
  const objects = new Map<string, Uint8Array>()
  let reservation: SnapshotReservation | null = null
  let committed: SnapshotRefs | null = null
  let fail = false
  const freeze = createSnapshotter({
    async saved() { return committed },
    async reserve(_lease, input) { return reservation ??= input ? { ...input, version: 1 } : null },
    async complete(_lease, value) { committed = value; return true },
    async download(ref) {
      const bytes = initial[Number(ref.id) - 1]?.[1]
      if (!bytes) throw new Error("unreadable")
      return bytes
    },
    async put(key, bytes) {
      if (fail && key.endsWith("/architecture.md")) throw new Error("interrupted")
      objects.set(key, bytes)
    },
    async get(key) { return objects.get(key) ?? null },
  })
  return { freeze: () => freeze(lease, task, project), task, objects, fail: (value: boolean) => { fail = value } }
}

test("invalid_required_attachment_never_commits_snapshot", async () => {
  for (const [files, role] of [
    [[["plan.md", encode("plan")]], "spec"],
    [[["spec.md", encode("spec")], ["second-spec.md", encode("s")], ["plan.md", encode("plan")]], "spec"],
    [[["spec.md", encode("spec")], ["plan.md", null]], "architecture"],
    [[["spec.md", encode("spec")], ["plan.md", encode("## Holdout when\nnot allowed")]], "holdout"],
    [[["spec.md", encode("spec")], ["plan.md", encode("plan")], ["holdout.md", null]], "holdout"],
  ] as [[string, Uint8Array | null][], string][]) {
    const f = fixture(files)
    assert.deepEqual(await f.freeze(), { ok: false, fault: { code: "files_unavailable", files: [role] } })
    assert.equal(f.objects.size, 0)
  }
})

test("gzip_is_optional_and_holdout_attachment_wins", async () => {
  for (const gzip of [null, encode("not gzip"), gzipSync("handoff")]) {
    const f = fixture([
      ["spec.md", encode("spec")], ["plan.md", encode("## Holdout when\nprivate heading\n## Done when\nvisible")],
      ["holdout.md", encode("npm run holdout")], ["handoff.gz", gzip],
    ])
    const result = await f.freeze()
    assert.ok(result.ok)
    assert.equal(result.refs.ignoredHeading, true)
    assert.equal(result.refs.gzip !== null, Buffer.isBuffer(gzip))
    assert.match(new TextDecoder().decode(f.objects.get(result.refs.architecture)), /visible/)
    assert.doesNotMatch(new TextDecoder().decode(f.objects.get(result.refs.architecture)), /private heading/)
    assert.equal(new TextDecoder().decode(f.objects.get(result.refs.holdout!)), "npm run holdout")
  }
})

test("retry_uses_persisted_version_not_changed_attachment", async () => {
  const f = fixture([["spec.md", encode("spec")], ["plan.md", encode("old")], ["second-plan.txt", encode("new")]])
  f.fail(true)
  await assert.rejects(f.freeze(), /interrupted/)
  f.task.attachments[1] = { ...f.task.attachments[2]!, name: "plan.md" }
  f.fail(false)
  const result = await f.freeze()
  assert.ok(result.ok)
  assert.equal(result.refs.version, 1)
  assert.equal(new TextDecoder().decode(f.objects.get(result.refs.architecture)), "old")
  f.task.attachments = []
  assert.deepEqual(await f.freeze(), result)
})
