# ShopUp live pilot — not run

## Last confirmed state

- Factory repository: [`Prismcro/dark-code-factory`](https://github.com/Prismcro/dark-code-factory).
  A read-only GitHub check on 2026-12-19 confirmed `main` is the default branch
  and `shopup-pilot.yml` is not registered. No dispatch or deployment was attempted.
- Disposable target fixture: `test/fixtures/shopup-pilot/target/`. In local
  Docker with no network egress, the untouched app served HTTP 200 with
  `{"status":"ok"}`. The operator checker reached its final assertion and
  failed: actual `undefined`, expected `true`. This is not a deployed target
  base SHA or live acceptance evidence.
- The dedicated ShopUp pilot board, disposable repo, App roles, live-model
  accounting, Worker cron/Queue, and private Storage still need deployment
  preflight. Existing board data is not evidence that the pilot board is ready.
- Local gates: 177 tests passed with PostgreSQL claim races and the Docker
  verifier boundary enabled; the nine-case harness, Worker bundle and OpenTofu
  validation passed. This does not establish vendor behavior on the intended
  installation.

## Run and record on the intended deployment

1. Register the factory workflow on the approved default branch. Provision
   the matched board and disposable repository; seed only `target/` into the
   target repo. Pin the lane IDs, verify the factory actor, and run
   `scripts/pilot-probe.ts` for `shopup`, `github`, and `inference`. The probes
   do not establish write attribution or actual role claims; record those
   separately on the intended installation. Keep merge disabled. Use `npm ci`
   for setup, `npm start` for boot, and allowlist `node assert-health.mjs` as
   the operator-owned holdout. Record the base commit and check output.
2. Move a real card through Backlog → PRD → ARCHITECTURE. Observe a scheduled
   poll that leaves the unsigned card untouched. Attach `health-spec.md`,
   `health-plan.md`, and the separately supplied `health-holdout.md`, then move
   it to Ready to Build. Wait for cron; do not dispatch manually.
3. Record ShopUp card, run, Actions and PR links; snapshot version; gate
   outcomes; base and published SHAs; red on the exact base and green on the
   exact PR head; one backlink; an open, unmerged PR; and unchanged target
   default branch. Do not copy secrets or hidden holdout contents into evidence.
4. Sign a second card missing a required attachment. Record its ESCALATED lane,
   reason, zero dispatches, and released run claim.

Steps 1–4 remain unverified live. No manual dispatch or canned patch counts.
