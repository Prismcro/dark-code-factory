# ShopUp first-build gap analysis

**Date:** 2026-12-19  
**Scope:** After removing GitHub Issues as queue/trigger ([rollback design](../docs/superpowers/specs/2026-12-19-shopup-only-factory-design.md)).  
**Milestone:** One ShopUp task → one bound Actions run → tested code diff → PR awaiting human review → link back on the ShopUp task.

This report is evidence from the **post-rollback repository tree**. It does not claim a live build ran.

## Summary

| Stage | Tested logic in repo | Runtime wired | Blocker class |
| --- | --- | --- | --- |
| 1. Register target | `acceptProject`, `checkClaimPin`, registry tests | No F1 sync job | Operator + Worker |
| 2. Poll & claim | `decideClaim` unit tests | `infra/worker.js` is 404 stub | Worker + Supabase |
| 3. Intake attachments | `matchTicketFiles` filename rules | No fetch/store/escalate | Worker + ShopUp API |
| 4. Dispatch & bind | Workflow YAML exist; no dispatch client | No authenticated dispatch | Worker + GitHub App |
| 5. Build & publish | Writer, sandbox, holdout, harness-pack | Not connected to ShopUp ticket | F4 workflow + Worker |

## 1. Register one non-factory target

**Evidence:** `src/registry/project.ts` (`acceptProject`), `src/registry/claim.ts` (`checkClaimPin` → `factory_repo` refusal), `test/registry.test.ts`, `infra/app-manifest.json`, `infra/scripts/github-app.ts`.

**Exists locally:** Pure functions refuse the factory repo as a target; tests pin claim behavior and attachment name matching.

**Missing / unverified:** A registered board/repo pair in the live registry store; GitHub App installation with `contents` + `actions` (or equivalent) on a **non-factory** target repo. Manifest/terraform prove factory-side setup, not target-side access.

**Smallest next step:** Seed one accepted project via the registry contract (manual row or minimal sync) pointing at a throwaway target repo with the app installed.

**Pass check:** `acceptProject` returns `factory_repo` for the factory repository; for a seeded non-factory target, an installation probe (GitHub App or PAT scoped to that repo) proves `contents` + Actions dispatch access; then `checkClaimPin` accepts the pinned repo for a Ready to Build ticket on that board.

## 2. Poll and claim durably

**Evidence:** `src/registry/claim.ts` (`decideClaim`), `infra/worker.js` (returns 404), `infra/worker.tf` (bindings for ShopUp/Supabase secrets), [2026-11-16-claim-loop-design.md](../docs/superpowers/specs/2026-11-16-claim-loop-design.md).

**Exists locally:** Claim decision table covered by tests (ignore / claim / dispatch / release / escalate for `ready_to_build` vs other columns).

**Missing / unverified:** Worker cron or queue handler that polls ShopUp, writes claim rows to Supabase, and enforces single-flight ownership.

**Smallest next step:** Implement F2 remainder on the Worker for **one** seeded board only.

**Pass check:** Two concurrent pollers yield one active claim row; an expired or unadvanceable claim releases without dispatching unrelated tasks.

## 3. Fetch and validate intake

**Evidence:** `src/registry/plan.ts` (`matchTicketFiles` — spec / plan / architecture filenames), `test/registry.test.ts`.

**Exists locally:** Filename selection and escalation paths for missing spec/plan in tests.

**Missing / unverified:** Download ShopUp attachments, validate markdown/holdout shape, persist accepted bytes, and escalate on ambiguous intake **before** dispatch.

**Smallest next step:** Given a claimed task id, fetch attachments via ShopUp API and run `matchTicketFiles` on real names; persist paths or object storage keys on the claim row.

**Pass check:** Missing, ambiguous, or unreadable required attachments release the claim, move the task to an escalated ShopUp status with a status-change note (per control-plane intake rules), and **never** dispatch; valid spec + plan pairs proceed to dispatch.

## 4. Dispatch and bind one Actions run

**Evidence:** Remaining `.github/workflows/` (`vertex-deploy.yml`, `vertex-smoke.yml`, `demo-ci.yml`, `harness-pack.yml`); parent control-plane design run-credential contract.

**Exists locally:** Independent Vertex and CI workflows; no Issue-triggered harness.

**Missing / unverified:** Worker-initiated `workflow_dispatch` (or equivalent) using the GitHub App, with run id bound to the claim row; reconciliation when dispatch succeeds but the Worker loses the response.

**Smallest next step:** Design F4 workflow inputs from claim row + stored spec/plan paths; implement dispatch from Worker with idempotency key = claim id.

**Pass check:** One authoritative **build** per claim: store the dispatched `workflow_run` id when the API returns it; if dispatch is accepted but the Worker loses the response, reconcile via the GitHub API before retrying (duplicate dispatch may create extra runs, but only the bound run id may mutate target state). Wrong workflow/ref/run identity is rejected; operator can open one Actions URL tied to the ShopUp task.

## 5. Build, verify, publish, link back

**Evidence:** `src/demo/runWriter.ts`, `src/demo/syntheticWriterSmoke.ts`, `src/demo/targetSandbox.ts`, `src/holdout/stages.ts`, harness-pack under `eval/harness-pack/`.

**Exists locally:** Writer apply/test loop with sandbox isolation; holdout and harness-pack regression in CI.

**Missing / unverified:** End-to-end wiring from F4 job → writer/reviewer on target worktree → PR open → ShopUp comment with PR URL.

**Smallest next step:** F4 job checks out target, runs holdout/harness gates configured for that ticket, opens PR, returns URL to Worker for ShopUp backlink.

**Pass check:** One traceable chain task id → claim row → Actions run → PR with tested diff; PR awaits human merge (merge automation not required).

## Operator recovery evidence (after a failure)

Inspect: ShopUp task id and status note; claim/run row timestamps in Supabase; attachment names/urls stored on the claim; Actions run URL and logs; terminal reason on the claim row; PR URL if reached.

## Remote cleanup (not done in rollback PR)

Trial GitHub Issues and labels; `Prismcro/dcf-demo-target` and its auto-review workflow; factory secrets/variables for issue demo (`DCF_DEMO_TARGET_*`, `DCF_DEMO_REVIEW_*`, optional Anthropic keys used only for demo); deployed WIF trust until `infra/vertex/bootstrap` is reapplied without retired workflow prefixes; default branch/ruleset notes from trial learnings.

## What passed locally for this rollback

`npm test`, `npm run harness-pack`, Vertex unit tests, `vertex-validate-models.ts`, and OpenTofu tests under `infra/vertex/{bootstrap,deploy}/tests/` on the rollback branch (no live GCP/GitHub calls).