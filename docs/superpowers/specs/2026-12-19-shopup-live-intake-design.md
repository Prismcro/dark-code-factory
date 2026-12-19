# Live ShopUp intake for the first factory build (F2 + F3)

Status: approved (2026-12-19). The pilot uses real ShopUp lanes and a disposable non-factory repo. [Implementation plan](../plans/2026-12-19-shopup-live-intake.md).

Parent: [control plane](2026-10-25-dcf-control-plane-design.md), amended by [QA](2026-12-15-qa-no-regression-leverage-design.md) and [ShopUp-only routing](2026-12-19-shopup-only-factory-design.md). See [architecture sheets 04–08, 12, 14–17](../../ARCHITECTURE.md) and the [first-build report](../../../reports/shopup-first-build-gap-analysis.md). The [F4 spec](2026-12-19-shopup-live-build-design.md) owns the build and shared live acceptance.

## Scope and approach

1. **Selected: one registered pilot board, production-shaped runtime.** Deploy the scheduled Worker → Queue → consumer and real ShopUp, Supabase database and Storage adapters. Seed one accepted registry row through the existing contract; a seed stands in for F1 sync, not for claim logic.
2. **Manual dispatch or stub intake.** Useful in automated tests, but fails the milestone because it bypasses lane polling, the real claim, or attachment intake.
3. **Full registry sync before a pilot.** Useful for rollout but unnecessary for one deliberately registered board.

No GitHub Issues, no planning-stage agents or replies, and no factory-repo target. Board 103 is the factory pickup queue, not the pilot product board. Scope all pilot discovery and writes to the registered pilot board. Do not poll an entire workspace looking for projects.

## Lane and decision contract

| Input or observation | Required result |
| --- | --- |
| Person moves Backlog → PRD → ARCHITECTURE | Human-only planning; the factory does not discover work there, write status, or reply. |
| Person moves ARCHITECTURE → Ready to Build | This signs the attached plan. On its normal schedule, the Worker lists Ready to Build for registered boards and enqueues one message per task. |
| Unregistered board, other lane, or another consumer wins the lock | Ignore. No run, no dispatch, no write on the losing path. |
| Claim succeeds, but re-fetch finds a moved task | Release the owned claim and stop. No attachment reads, status write, or dispatch. |
| Board is missing or its current name differs from the pinned repo | Refuse the claim; if the card still exists and is writable on the pilot board, escalate with the reason. Never derive a replacement repo. |
| Required attachment missing, ambiguous, or unreadable | Set ESCALATED using the status call's note, release the claim, spend no architecture return and do not dispatch. |
| Valid intake | Persist the accepted snapshot, move ShopUp to In Progress, advance the run to DISPATCHED and make the F4 handoff recoverable. |
| Person moves ESCALATED → Ready to Build | A new run can claim it. Execution retries reset; the ticket's architecture-return count does not. |

This covers T1–T8, T21, and GR-1/GR-5. T6 is retired: claim never returns a card to ARCHITECTURE. F4 applies GR-3/GR-4, including cancellation after a human move out of In Progress.

## Registry, attachment and storage contract

- Accept the pilot seed only after verifying the actual board ID and name, the repo `{factory owner}/{board name}`, App installation, the reviewed `run` block, and the non-factory target refusal. Ignore ShopUp's `repo` field. Keep `merge_switch` off. The Worker rechecks the board pin each claim; it never creates registry entries.
- Call the existing filename matcher; exactly one openable `.md` spec (`spec` but not `plan`) and one openable `.md` architecture (`plan` but not `spec`), case-insensitive. Description text is not a substitute. Missing or repeated general headings do not block dispatch. Store exactly one usable gzip handoff if present; omit none, ambiguous, or unreadable gzip without blocking.
- Apply the QA amendment: a unique `holdout` markdown attachment wins over a `Holdout when` section in the architecture file; ambiguous or unreadable holdout evidence fails intake, and invalid checks are rejected against the reviewed holdout allowlist. Record precedence in the status-change note when both sources are present. No holdout is valid in normal operation; the pilot requires one. Store holdout separately and strip the section from writer-visible architecture even when an attachment wins.
- Copy accepted files into private Supabase Storage keyed by task and plan version. Freeze snapshot references on the run before dispatch; retries of that run use that snapshot, not edited ShopUp attachments. Do not expose holdout content, signed URLs, or credentials in dispatch inputs or logs. A partially written snapshot cannot become dispatchable.

## Durable handoff and recovery

- Cron discovers Ready to Build and sweeps stalled rows; Queue delivery is at-least-once. Use the partial unique constraint on active `task_id` from CLAIMED through PUBLISH (INV6). Keep the existing pure decisions where they fit; make the state change and side-effect ownership conditional on the owned run and its expected state. A unique insert by itself does not authorize two deliveries to advance the winning row.
- Persist transition intent before side effects, with a stable action marker in the status note. Re-read the current lane before a Worker-owned write. Preflight whether ShopUp can read back attributable evidence (task, Factory account, action marker, transition) or guarantees idempotent writes; lane equality alone is not proof of who wrote it. After an ambiguous response, acknowledge only proven success, retry only on proven non-application while the original lane is still eligible (or through a verified idempotent operation), and otherwise pause for operator reconciliation with the intent preserved. Never blindly replay a note or overwrite an observed human move. ShopUp has no compare-and-set; do not claim atomicity across the two systems. A status change gets one note, not a second comment.
- Re-enqueue stuck CLAIMED work. For a recoverable partial advance, resume from persisted evidence without re-versioning a frozen snapshot. A pre-dispatch claim that cannot advance by the deadline releases according to Sheet 08 only after external write intents are resolved. An ambiguous ShopUp write retains its intent and active lock past the deadline and raises an operator-visible reconciliation item; neither expiry nor a late delivery can start a new run. Where dispatch might already have been accepted, reconcile under F4 before treating it as unstarted. If an unrecoverable unbound row must be released after the Worker put the ticket In Progress, leave an operator-visible reason and use the permitted In Progress → ESCALATED transition only if the Worker still owns that lane. Never leave an unexplained In Progress card with no recoverable run.
- Handoff to F4 is a durable DISPATCHED row with internal run ID, task ID, board ID, pinned repo, expected human lane, frozen snapshot references, and a persisted dispatch intent. Store the target's default branch and resolved base commit before attempting dispatch. Only the live F4 dispatcher consumes that intent; test doubles never count as live acceptance.

## Verification and builder decisions

Automated coverage: every decision above, concurrent insert and repeated delivery of the winner, a move between listing and re-fetch, pin drift, each attachment failure, optional gzip, holdout precedence and redaction, and crashes after file storage or status acceptance. Verify storage failures cannot dispatch, the status note is not duplicated on retry, a lost status response followed by deadline expiry retains the lock without a second write, and the losing delivery cannot delete the winner. Run the existing factory harness pack for harness changes; it is not pilot acceptance.

Choose and document cron interval, queue retry/dead-letter behavior, claim deadline, migration mechanism and status ID mapping from the actual board. Preflight the dedicated ShopUp account's lane, attachment and write capabilities, plus database and queue readiness. Update the [environment inventory](../../environment-variables.md) in implementation for any new or changed setting. Live proof uses normal scheduled pickup as specified in F4, not a direct queue injection or a manual dispatch.
