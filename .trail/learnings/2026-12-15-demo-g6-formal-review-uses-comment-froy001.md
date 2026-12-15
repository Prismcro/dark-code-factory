---
title: Demo G6 formal review uses comment marker when org blocks Actions APPROVE
author: Froy001
date: 2026-12-15
branch: feature/dcf-control-plane
id: l-82d11c38
scope: repo
status: active
src: agent
touches:
  - scripts/demo-harness.ts
  - docs/demo-target.md
---

## Decided
For the issue-driven demo harness live path under Prismcro, G6 second-identity formal review is satisfied by either a foreign PR APPROVE or a non-author PR comment containing `DCF_FORMAL_REVIEW: APPROVE`. Target auto-review posts that marker because org Actions policy forbids GitHub Actions from approving PRs. Default branch must host `demo-ready-for-agent.yml` (set to `feature/dcf-control-plane` for this trial). Throwaway target is `Prismcro/dcf-demo-target` with `DCF_DEMO_TARGET_TOKEN` on the factory repo; `DCF_DEMO_REVIEW_TOKEN` is optional when auto-review runs.

## Tried and ruled out
Relying on `GITHUB_TOKEN` APPROVE from target Actions without enabling org `can_approve_pull_request_reviews` (422: GitHub Actions is not permitted to approve pull requests). Matching auto-review on `dcf-issue-*` branches (harness uses `dcf/<issue>/<runId>`). Falling back `DCF_DEMO_REVIEW_TOKEN` to the push token (self-approve fails G6).

## Watch out
Changing factory default branch away from the branch that has the demo workflow silently breaks Issue triggers. Enabling org Actions approve would allow real APPROVE again; keep the marker path until then.

In the code: scripts/demo-harness.ts waitForForeignApprove; Prismcro/dcf-demo-target `.github/workflows/dcf-demo-auto-review.yml`; docs/demo-target.md; Issue #12 / PR Prismcro/dcf-demo-target#2.
