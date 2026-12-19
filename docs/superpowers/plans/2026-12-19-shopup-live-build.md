# Bound ShopUp Build Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A scheduled ShopUp pickup produces one verified, open PR against a disposable repo and links it back to the task.

**Architecture:** The Worker owns dispatch, identity binding, phases and recovery. The factory workflow builds a bundle, independently verifies it, and grants a separate publish job permission only for that verified candidate.

**Tech Stack:** TypeScript, repository Node test runner, GitHub Actions/App/OIDC, Git bundles, isolated job-local target runtime, OpenTofu, Cloudflare and Supabase.

**Spec:** [Bound build design and live acceptance](../specs/2026-12-19-shopup-live-build-design.md). Requires the [intake plan](2026-12-19-shopup-live-intake.md).

## Global Constraints

- Factory default-branch workflow only; one authoritative Actions run and first attempt per internal run, even if recovery creates extra dispatch runs. No secret dispatch inputs. Never place a factory workflow or secret in a target repo.
- Target access is read-only for build and verify; only authorized PUBLISH gets write access. Verify independently enforces holdout. Publish never boots or executes target code.
- Use `dcf/<task_id>/<run_id>`, deterministic `--no-renames` path checks, three execution retries, three ticket architecture returns, and the 200,000 default token cap. Infrastructure/verify/publish-gate failures spend no execution retry.
- The target is disposable, but the live acceptance uses real lane polling, live model generation and a held-out check on the exact PR head. Merge stays off.
- `T <name>` means `node --experimental-strip-types --test test/<name>.test.ts`. Commit each green task by its explicitly named paths. Live calls below are execution steps, not results from writing this plan.

## Review Focus

- A human dispatch with the correct internal ID and a GitHub rerun cannot authorize work (Task 1).
- Cross-role or stale reports cannot advance the row or widen target access (Task 2).
- An invalid plan can be reviewed without booting a rejected candidate (Task 3).
- Output fabricated by target code cannot enter the verifier's trusted control channel (Task 4).
- A dead publisher cannot lose its active lock while the PR, prior closure or backlink is unresolved (Task 5).

## Tasks

### Task 1: Dispatch provenance and binding

**Files:** Create `src/pilot/actions.ts`, `infra/migrations/002_pilot_build.sql`, `.github/workflows/shopup-pilot.yml`, `test/pilot-actions.test.ts`; extend `scripts/pilot-probe.ts`, `src/pilot/intake.ts`.

**Interfaces:** `dispatch(intent: DispatchIntent): Promise<DispatchObservation>`; `bindFirstAttempt(intent: DispatchIntent, identity: JobIdentity, metadata: ActionsRunMetadata): Promise<BindResult>`. `JobIdentity` includes repo, workflow/ref, role, Actions run ID and attempt. The GitHub adapter also resolves the pinned target's default branch/base SHA.

- [ ] Add `returned_run_id_binds_once`, `lost_response_needs_attributable_app_dispatch`, `human_dispatch_with_matching_input_is_denied`, and `rerun_and_duplicate_cannot_bind`. Assert an in-flight call waits, and an unproven fallback never grants a target token.
- [ ] Run `T pilot-actions`; expect missing dispatcher/binder failures.
- [ ] Implement factory App dispatch, persisted correlation, and atomic first binding. Use a returned ID when available; fallback matches GitHub-side App actor ID, workflow, ref, event and correlation, or stays disabled. Use `pilot-probe.ts github` to record OA-2/OA-3 and distinguish the trusted workflow roles on the actual plan. The workflow at this step must not receive target write access.
- [ ] Run `T pilot-actions` and `T pilot-intake`; expect pass, including the F4-configured handoff.
- [ ] Commit the named paths.

### Task 2: Run interface and credential boundaries

**Files:** Create `src/pilot/run-api.ts`, `test/pilot-run-api.test.ts`; update `infra/worker.js`, `infra/migrations/002_pilot_build.sql`, `docs/environment-variables.md`.

**Interfaces:** `handleRunRequest(request: Request): Promise<Response>` serves `credentials`, `metrics`, `snapshots`, `publish-outcome` under `/api/internal/runs/{id}`. `CandidateIdentity` is `{ baseSha: string; headSha: string; digest: string }`. Reports include role, stage, monotonic cumulative tokens and, where applicable, the candidate identity. Store outstanding credentials for revocation without logging or exposing them.

- [ ] Add `wrong_role_or_stale_report_is_denied`, `replay_does_not_double_count`, `writer_snapshot_has_no_holdout`, and `publish_token_requires_verified_candidate_and_current_lane`. Cover OIDC verification failures, exact repo/permission scoping, acknowledgement replay and terminal/cancel revocation.
- [ ] Run `T pilot-run-api`; expect the new endpoints and permission assertions to fail.
- [ ] Wire established OIDC verification, persisted phase transitions, private snapshot delivery, and GitHub App credentials. Only the trusted verify role may authorize PUBLISH for its matching candidate; final phase acknowledgements are synchronous.
- [ ] Run `T pilot-run-api`, `T pilot-actions` and `T worker`; expect pass with no live credentials.
- [ ] Commit the named paths.

### Task 3: Live writer and build gates

**Files:** Create `src/pilot/build.ts`, `src/pilot/path-gate.ts`, `test/pilot-build.test.ts`; update `.github/workflows/shopup-pilot.yml`, `scripts/pilot-probe.ts`, `docs/environment-variables.md`.

**Interfaces:** `buildCandidate(input: BuildInput): Promise<BuildOutcome>` produces the git bundle and `CandidateIdentity`, or a categorized failure. `checkPaths(input: PathGateInput): Promise<PathGateResult>` checks the candidate against reviewed `Allowed paths` before boot. `BuildInput` includes frozen writer and holdout references through separate phase-scoped delivery, registry `run` block and pinned base SHA.

- [ ] Add `no_boot_for_rejected_diff_or_plan_diagnosis`, `review_is_fresh_and_only_review_can_return_architecture`, and `budgets_and_failure_context_are_bounded`. Assert hidden source never reaches the writer, retries reuse the branch and stop after three, a fourth architecture return escalates, and cap accounting terminates a run. Verify registry configuration, not the model or target, selects boot/check commands.
- [ ] Run `T pilot-build`; expect missing gate and orchestration failures.
- [ ] Implement real inference using existing writer/reviewer/provider primitives, never the default host execution in `runWriterOnce`. Run path gate, isolated dynamic environment, visible checks, hidden holdout, and fresh review in order; run plan diagnosis without candidate execution when inputs cannot be interpreted. Choose the authorized spend-limited provider in preflight, validate OA-5, and verify any required workflow-specific Vertex trust before invoking it.
- [ ] Run `T pilot-build` and `npm test`; expect pass with fakes. `node --experimental-strip-types scripts/pilot-probe.ts inference` is the separate live capability check, not acceptance.
- [ ] Commit the named paths.

### Task 4: Independent verifier and no-execution publish gate

**Files:** Create `src/pilot/verify.ts`, `src/pilot/publish.ts`, `test/pilot-verify.test.ts`, `test/pilot-publish.test.ts`; update `.github/workflows/shopup-pilot.yml`.

**Interfaces:** `verifyCandidate(input: VerifyInput): Promise<VerifyOutcome>` acknowledges a `CandidateIdentity` and independent result. `publishCandidate(input: PublishInput): Promise<PublishOutcome>` only accepts an authorized candidate and returns PR URL/head or a recovery fault; persist intent before granting access.

- [ ] Add `fabricated_target_output_cannot_authorize_publish`, `bundle_or_path_mismatch_prevents_verify_boot`, `publish_runs_no_candidate_code`, and `conflicting_branch_or_pr_is_not_a_success`. Assert the verifier's private workspace, holdout source and reporter stay outside the target runtime, and the verified digest/head are the only publishable identity.
- [ ] Run `T pilot-verify` and `T pilot-publish`; expect missing implementations.
- [ ] Wire separate build, verify and publish jobs with per-role credentials. Implement independent path/identity checks and holdout evaluation; recheck identity and paths in publish before Git writes. Push only the deterministic branch and open only the matching PR. Supply recoverable, attributable transition and prior-PR close records for Task 5.
- [ ] Run `T pilot-verify`, `T pilot-publish` and `T pilot-run-api`; expect pass.
- [ ] Commit the named paths.

### Task 5: Sweep and idempotent PR handback

**Files:** Create `src/pilot/sweep.ts`, `test/pilot-sweep.test.ts`; update `src/pilot/publish.ts`, `src/pilot/run-api.ts`, `src/pilot/intake.ts`, `infra/worker.js`, `docs/environment-variables.md`.

**Interfaces:** `sweepBoundRuns(): Promise<void>` and `reconcilePublish(runId: string): Promise<ReconcileOutcome>`. Extend the F2/F3 queue/sweep with expected-lane checks and verified publish/backlink observations; keep PUBLISH active while a side effect remains ambiguous.

- [ ] Add `human_move_cancels_without_lane_rewrite`, `silent_or_hung_run_uses_no_execution_retry`, `lost_pr_or_backlink_ack_does_not_duplicate`, and `death_after_prior_pr_close_recovers_or_records_manual_action`. Assert cancellation revokes outstanding credentials; an unresolved publish retains the lock; a new claim is permitted only after the outcome is resolved; proven success links the PR once and sets PR OPEN.
- [ ] Run `T pilot-sweep`; expect missing recovery behavior.
- [ ] Implement Worker-owned run sweep, owned orphan recovery, and backlink/status reconciliation. Use persisted expected lane and action markers; when attribution is unavailable, retain the lock and record operator recovery rather than guessing. Keep merge disabled.
- [ ] Run `T pilot-sweep`, `npm test`, `npm run harness-pack`, and `git diff --check`; expect green. Run Trail rebuild/freshness checks after structural edits, and separate pre-existing rollback learning conflicts from any new finding.
- [ ] Commit the named paths. Obtain a fresh whole-branch review and clear findings before the live pilot.

### Task 6: Run the disposable pilot on the real lanes

**Files:** Create `test/fixtures/shopup-pilot/{health-spec.md,health-plan.md,health-holdout.md}` and `reports/shopup-live-pilot.md` during execution. Supply the holdout from the operator side only; do not make the factory fixture directory part of writer input.

- [ ] Provision the matched board/repo and validated pilot seed. On the intended deployment, run the three capability probes; record lane IDs, ShopUp recovery mode, App dispatch/role evidence, repo/default-branch ruleset, live model and accounting, Worker cron/Queue and private Storage readiness. A failed prerequisite blocks the live milestone.
- [ ] Boot the untouched target with no production credentials. Record base SHA and HTTP 200; prove the operator-owned check fails because `ready: true` is missing while the previous fields still pass.
- [ ] Move a real card through Backlog → PRD → ARCHITECTURE, observe a completed poll with no factory pickup, attach the three files, then move it to Ready to Build. Let the scheduled poll alone start the job.
- [ ] Verify and record task/run/Actions/PR links, snapshot version, stage outcomes, verified and published SHA, red-on-base/green-on-head, one backlink, open unmerged PR, and unchanged default branch. The head under test must be exactly the PR head.
- [ ] Sign a second real card missing a required attachment; record ESCALATED and its reason, zero dispatch, and no active claim remaining.
- [ ] Save sanitized results with a pass/fail for each condition. If blocked, record the last confirmed state and reason; never substitute manual kickoff or a canned patch.
