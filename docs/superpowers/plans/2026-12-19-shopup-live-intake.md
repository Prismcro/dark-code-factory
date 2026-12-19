# Live ShopUp Intake Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A scheduled poll claims a real, signed ShopUp ticket once and durably hands its immutable intake snapshot to F4.

**Architecture:** Cloudflare cron discovers work on the seeded board and enqueues it. The consumer uses ShopUp for the human lane, Supabase for machine state and the single-flight lock, and private Supabase Storage for accepted attachments.

**Tech Stack:** TypeScript, repository Node test runner, Cloudflare Workers/Queues, OpenTofu, Supabase Postgres and Storage.

**Spec:** [Live intake design](../specs/2026-12-19-shopup-live-intake-design.md). Continue with the [bound build plan](2026-12-19-shopup-live-build.md); only that plan can satisfy the joint live acceptance.

## Global Constraints

- One registered pilot board, same-named non-factory repo, merge off. Never enroll board 103, discover projects, or route from ShopUp's `repo` field.
- Only Ready to Build is polled for new work. Leave Backlog, PRD and ARCHITECTURE alone. Use the existing registry and claim decisions, including pure filename rules.
- Use a unique active `task_id` in Supabase; only the current fenced owner can advance or release. A timeout does not erase unresolved external writes.
- Keep snapshot bytes private and frozen per plan version. No GitHub dispatch in F2/F3 and no fake dispatch that looks successful.
- `T <name>` below means `node --experimental-strip-types --test test/<name>.test.ts`. Commit each green task by its explicitly named paths. Do not deploy from this plan by itself.

## Review Focus

- Wrong board or lane on later pages does not enter the queue (Task 1).
- Expired consumer ownership cannot advance or delete another owner's row (Task 2).
- An updated ShopUp attachment cannot change an already-frozen snapshot (Task 3).
- A moved task stops before attachment downloads (Task 4).
- Lost status acknowledgement plus deadline expiry retains the lock without replaying the note (Task 4).

## Tasks

### Task 1: ShopUp adapter and capability evidence

**Files:** Create `src/pilot/shopup.ts`, `scripts/pilot-probe.ts`, `test/pilot-shopup.test.ts`.

**Interfaces:** `listReady(boardId: string, statusId: string): Promise<TaskRef[]>`; `getBoard(id: string): Promise<Board | null>`; `getTask(id: string): Promise<ShopUpTask | null>`; `downloadAttachment(ref: AttachmentRef): Promise<Uint8Array>`; `setStatus(intent: StatusIntent): Promise<void>`; `observeTransition(intent: StatusIntent): Promise<"applied" | "not-applied" | "unknown">`. `StatusIntent` carries task, board, from/to status IDs, factory actor, and stable note marker. Task evidence includes the current lane and attachment IDs and names.

- [ ] Write `lists_only_requested_board_and_ready_lane_on_every_page` and `lane_equality_is_not_write_attribution`. Assert later pages keep both filters, ingestion rejects mixed-board/lane responses, and an unattributed lane observation is `unknown`. Add cases for unreadable binary responses and matched marker/actor/task/transition.
- [ ] Run `T pilot-shopup`; expect missing adapter failures.
- [ ] Implement the HTTP adapter and `pilot-probe.ts shopup` using the dedicated account; obtain exact API routes, pagination and attachment format from the supported ShopUp contract. Expose sanitized capability results; if attributable readback or idempotency is not supported, retain the `unknown` branch.
- [ ] Run `T pilot-shopup`; expect pass. In the later live preflight use `node --experimental-strip-types scripts/pilot-probe.ts shopup` against a disposable card to record actual lane IDs and attachment/status capabilities.
- [ ] Commit the named paths.

### Task 2: Registry seed, ticket records and fenced run claims

**Files:** Create `infra/migrations/001_pilot_intake.sql`, `src/pilot/run-store.ts`, `scripts/pilot-seed.ts`, `test/pilot-run-store.test.ts`; update `docs/environment-variables.md`.

**Interfaces:** `tryClaim(taskId: string, boardId: string): Promise<ClaimLease | null>`; `advanceOwned(lease: ClaimLease, expectedState: RunState, patch: RunPatch): Promise<boolean>`; `releaseOwned(lease: ClaimLease, expectedState: RunState): Promise<boolean>`. Lease contains run ID plus a fence checked on each write. Persist ticket plan version and return budget separately from run retry count. Seed validates real board, repo and App evidence with `acceptProject`.

- [ ] Add `two_database_sessions_get_one_claim`, `expired_fence_cannot_write_or_delete_winners_row`, and `resigning_resets_run_budget_not_ticket_budget`. Assert one insert wins and an invalid or factory-repo seed cannot enter the project table through the seed command.
- [ ] Run `T pilot-run-store` against an empty disposable Postgres database; expect missing schema or store errors.
- [ ] Add the private schema, partial active-state unique index, transaction-backed lease operations and seed command. Check owner/fence and expected state on updates; enforce separation of ticket and run counters. Document disposable DB setup and migration invocation.
- [ ] On the disposable DB run `psql "$PILOT_TEST_DB_URL" -v ON_ERROR_STOP=1 -f infra/migrations/001_pilot_intake.sql` and `T pilot-run-store`; expect both sessions and stale-fence cases to pass.
- [ ] Commit the named paths.

### Task 3: Immutable attachment snapshot

**Files:** Create `src/pilot/snapshot.ts`, `test/pilot-snapshot.test.ts`; extend the Task 2 migration and store for snapshot references if required.

**Interfaces:** `freezeSnapshot(lease: ClaimLease, task: ShopUpTask, project: AcceptedProject): Promise<SnapshotResult>` returns either frozen version plus private spec, writer architecture, optional gzip and holdout refs, and a precedence-note flag, or a typed intake fault. Only a complete snapshot may enter the run row.

- [ ] Add `invalid_required_attachment_never_commits_snapshot`, `gzip_is_optional_and_holdout_attachment_wins`, and `retry_uses_persisted_version_not_changed_attachment`. Cover missing, duplicate and unreadable roles; invalid holdout allowlist entries; heading stripping even when the attachment wins; an interrupted storage write; and a change to the original ShopUp files after freeze.
- [ ] Run `T pilot-snapshot`; expect missing implementation failures.
- [ ] Implement with `matchTicketFiles` and existing holdout parsing/validation helpers. Persist the reserved version and claimed attachment identities, publish its refs only after all objects exist, and keep the writer view separate from hidden acceptance.
- [ ] Run `T pilot-snapshot` and `T registry`; expect pass.
- [ ] Commit the named paths.

### Task 4: Connect cron, Queue and recoverable handoff

**Files:** Create `src/pilot/intake.ts`, `scripts/build-pilot-worker.ts`, `test/pilot-intake.test.ts`; update `infra/worker.js`, `infra/worker.tf`, `test/worker.test.ts`, and `docs/environment-variables.md`.

**Interfaces:** `discoverReady(): Promise<void>`, `consume(message: { boardId: string; taskId: string }): Promise<void>`, `sweepIntake(): Promise<void>`. `DispatchIntent` commits with DISPATCHED: run/task/board IDs, expected lane, pinned repo, default branch and base SHA, snapshot refs and correlation ID. Inject a repo metadata reader here; F4 supplies the authenticated GitHub implementation.

- [ ] Add `moved_after_listing_stops_before_attachment_io`, `pin_drift_never_retargets`, and `status_response_lost_through_deadline_keeps_lock`. Assert expired ambiguous intent cannot be released or replayed; proven applied intent advances exactly once; a stale consumer never deletes the winner. Test that intake-only wiring neither calls Actions nor moves a real valid card to In Progress if the F4 consumer is disabled.
- [ ] Run `T pilot-intake` and `T worker`; expect the new scheduled, queue, and recovery cases to fail on the stub.
- [ ] Implement scheduled and queue handlers, persist status intents before writes, and enable the real kickoff only with the F4 dispatcher configured. Bundle the single upload artifact deterministically. Configure the pilot cron, bounded queue attempts/DLQ and migration order; document each selected value and the operator reconciliation state.
- [ ] Run `T pilot-intake`, `T worker`, the Worker build command, and `tofu -chdir=infra validate` after initialization; expect green tests and a valid config without deployment.
- [ ] Commit the named paths. Hand the green intake seam and its `DispatchIntent` to F4.
