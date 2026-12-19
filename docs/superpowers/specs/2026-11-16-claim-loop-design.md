# Claim loop (F2 remainder)

Date: 2026-11-16

Status: historical draft. For production-shaped F2/F3 and the first live run, see the [live ShopUp intake design](2026-12-19-shopup-live-intake-design.md). The fake attachments and dispatch below are test scaffolding only, not a live milestone.

Parent: [2026-10-25-dcf-control-plane-design.md](2026-10-25-dcf-control-plane-design.md) (approved). Drawings: [docs/ARCHITECTURE.md](../../ARCHITECTURE.md) sheets 04, 05, 08, 14, 15, 17. Pure decision already shipped: [2026-10-31-claim-decision-design.md](2026-10-31-claim-decision-design.md). Registry contract: [2026-10-31-registry-contract-design.md](2026-10-31-registry-contract-design.md). If this file and the parent disagree, the parent wins.

Tracker: ShopUp [#4503](https://tasks.shopup.vip/boards/103?task=4503).

## Intent

Turn `decideClaim` into a live-shaped Worker loop without yet doing ticket-file I/O or the Actions build. A scheduled cron discovers work, a Cloudflare Queue fans out one message per ticket, and a consumer gathers evidence, calls `decideClaim`, and applies the move through narrow ports. Tests use fakes. A temporary seed row stands in for registry sync.

## Goals

- **G1.** Per-ticket fan-out: cron enqueues; a queue consumer performs at most one ticket’s claim advance.
- **G2.** Honor sheet 08 / `decideClaim` moves: ignore, claim, release, escalate, dispatch (with and without `setInProgress`).
- **G3.** Enforce single-flight with a Supabase unique constraint on active run rows for a `task_id` (`INV6`).
- **G4.** Cover CLAIMED / unbound DISPATCHED crash recovery by re-enqueueing stuck rows (pre-build half of the liveness sweep).
- **G5.** Keep `decideClaim` pure and unchanged; all I/O lives in ports the consumer calls.

## Non-goals

- Fetching, opening, or storing spec / architecture / gzip attachments (**F3**).
- Real `workflow_dispatch`, OIDC credentials, build stages, publish, merge (**F4** / **F5**).
- Registry sync from `projects/*.yaml` (**#4505**); App install on targets; rulesets.
- Bound-job liveness after `actions_run_id` is set (**INV7** post-bind), PR OPEN → MERGED poll, T22 cancel on person move during In Progress build stages.
- PRD / ARCHITECTURE comment agents (removed from Sheet 17; factory does not converse on those columns).

## Anti-goals

- Discovering projects from ShopUp board lists (projects stay seeded / sync-written only).
- Putting ShopUp, Supabase, or GitHub calls inside `decideClaim`.
- A serial cron that performs every ticket’s advance in one invocation.
- Treating empty stub file evidence as a reason to escalate in the happy path of this seam.
- Writing a `PROJECT` row from a poll or claim (Sheet 14).

## Constraints

- Parent transitions and write-ownership (Sheet 15) hold.
- Lock is the insert of a run row under the unique active-`task_id` constraint, not a ShopUp conditional update.
- ShopUp stays Ready to Build until the first dispatch with `setInProgress: true`.
- Queue delivery is at-least-once; applying a move must be safe to retry (unique insert loss → `release` / ignore paths already in `decideClaim`).
- Bootstrap already created the Worker script and secrets; this seam adds cron, queue binding, schema, and Worker logic.
- File evidence in this seam is **stubbed**: the consumer passes `files: { status: "ok", spec, architecture }` with placeholder names when exercising dispatch. Escalate-on-unavailable remains testable by injecting `unavailable` in fakes. No Storage writes.
- `workflow_dispatch` is a port that, in this seam’s default fake and first live stub, records intent and returns success without calling GitHub. Real dispatch is F4.
- Registered projects come from a **temporary seed** (SQL or one-off insert into `project`). Sync replaces the seed later; the read path is the same.

## Approaches

Three shapes were considered for fan-out and packaging of the loop.

1. **Cron → Cloudflare Queue → consumer** (chosen). Cron lists Ready to Build tickets on seeded boards and stuck CLAIMED / unbound DISPATCHED runs, enqueues `{ task_id }` (and optionally a hint). Consumer loads evidence, calls `decideClaim`, applies the move. Matches the parent’s fan-out note; single-flight stays in Supabase.
2. **Durable Object per ticket.** Strong per-ticket serialization, but overlaps `INV6` and adds sticky state this seam does not need.
3. **In-process parallel `waitUntil` only.** Still one invocation’s budget; fights the fan-out decision.

**Chosen: 1.** Partner decisions that bound the rest of the design: stub file evidence (F3/F4 later); temporary project seed; fakes in CI before live wiring; Cron → Queue.

## Shape

```
cron (scheduled)
  → list Ready-to-Build task ids for seeded board_ids
  → list stuck CLAIMED / unbound DISPATCHED run task ids
  → enqueue one Queue message per task_id (dedupe in-batch by task_id)
queue consumer
  → load ports: project seed, run row, ShopUp task (column, board), board name
  → stub files ok (or injected unavailable in tests)
  → decideClaim(situation)
  → apply move via ports
```

### Ports (names left to the builder; responsibilities fixed)

| Port | Responsibility |
| --- | --- |
| `Projects` | Read registered `{ repo }` by `board_id`, or absent. Seed-backed now; sync later. Never insert from claim. |
| `Runs` | Insert CLAIMED (unique active), read row, delete, set DISPATCHED, set `unadvanceable` inputs from timestamps / flags the builder defines. |
| `Tickets` | Ensure ticket record exists at first claim (arch return count, empty storage paths until F3). |
| `ShopUp` | List Ready to Build by board; get task; set status with required `note` (In Progress / ESCALATED). Factory account only. |
| `Dispatch` | Stub: accept run id + repo + base branch placeholder + empty storage paths; no GitHub call in this seam’s stub. |
| `Clock` | Now, for stuck / unadvanceable thresholds. |

### Moves the performer applies

Exactly the claim-decision table: `ignore` no-ops; `claim` inserts CLAIMED; `release` deletes or not per flag; `escalate` deletes row, sets ESCALATED with fault in the status note, spends nothing; `dispatch` optionally sets In Progress, sets row DISPATCHED, calls Dispatch stub (re-dispatch leaves column alone).

This seam does **not** store attachment bytes before dispatch. Storage paths on ticket/run stay empty until F3. Parent Sheet 08’s “store both files” step is deferred; the machine still moves to DISPATCHED so the loop is testable end-to-end with stubs.

### Schema (logical)

Align with Sheet 14; exact SQL is the builder’s call:

- `project` — at least `board_id`, `board_name_at_registration`, `owner_name` / repo, merge_switch, token_cap, run_block JSON. Seed one or more rows for tests and early live.
- `ticket` — `task_id` PK, `board_id`, `arch_return_count`, plan version, storage paths (empty ok).
- `run` — id, `task_id`, machine state, exec retries, token fields, `actions_run_id` null until F4 bind, heartbeats, storage path copies. **Unique `task_id` among states CLAIMED…PUBLISH.**

Migrations live in-repo and apply with the Worker/schema story the builder picks (Supabase SQL via OpenTofu or a migration runner). Vector stays enabled from F0; unused here.

### Stuck / unadvanceable

- Cron re-enqueues CLAIMED rows and DISPATCHED rows with no `actions_run_id` (unbound).
- `unadvanceable` is true when the caller could not finish an advance and the builder’s threshold since last attempt (or row creation) has passed. Exact duration is left to the builder; must exceed a slow ShopUp round-trip with margin.
- Bound DISPATCHED (`actions_run_id` set) is not this seam’s job (`decideClaim` → `ignore`; INV7 later).

### Testing

- Unit/integration tests with in-memory or stub ports: every `decideClaim` move applied once; unique-insert loss; stuck CLAIMED re-advance; unbound DISPATCHED re-dispatch stub; escalate note carries fault code.
- No live ShopUp/Supabase/GitHub required for green CI in this seam.
- Optional later: a manual live poke with seed + real ShopUp is out of the test bar.

### Worker packaging

Replace the empty `infra/worker.js` 404 shell with the claim-loop Worker (modules that import or bundle `decideClaim`). OpenTofu continues to publish the script and must gain queue + cron bindings without declaring secret bindings (F0 rule). Exact bundler is the builder’s call.

## Left to the builder

- Cron interval, queue batch size, retry/dead-letter policy, and the unadvanceable duration.
- Exact table/column names, migration tool, and seed file format.
- TypeScript module layout under `src/` (performer vs ports vs Worker entry).
- How ShopUp “Ready to Build” / “In Progress” / “ESCALATED” status ids are configured (env vs seed).
- Placeholder base branch string for the Dispatch stub until F4 reads the default branch from GitHub.
- When to flip ports from fakes to live clients (after this seam’s tests are green; not part of the first green bar).

## Test bar

A fixture run proves: seeded board + Ready to Build + open lock → claim then dispatch with `setInProgress` and Dispatch stub called; second concurrent claim insert loses and releases without delete; unregistered board ignored; CLAIMED + moved column releases and deletes; pin mismatch escalates; injected `files.unavailable` escalates; unbound DISPATCHED re-dispatches without setting In Progress; bound DISPATCHED ignored. No attachment HTTP and no GitHub HTTP in those fixtures.
