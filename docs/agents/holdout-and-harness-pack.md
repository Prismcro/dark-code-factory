# Holdout acceptance and harness pack

## Product holdout (target builds)

- Optional ticket attachment: name contains `holdout`, not `spec` or `plan` (e.g. `acceptance-holdout.md`).
- Or architecture heading exactly `Holdout when`. Attachment wins if both exist.
- Lines must be `HTTP /path` or a command listed in the project’s `run.holdout_checks`.
- CODE GEN never sees holdout source. Build HOLDOUT failures retry; **verify** job is authoritative; publish does not run holdout.

## Harness pack (this repository)

- Tasks live under `eval/harness-pack/tasks/`.
- CI check name: `harness-pack`. Require that check on `main` once the workflow is live.
- Ship on **holdout** split vs `baseline.json`. Do not bump baseline from train-only gains.
- Add new regression cases as `split = "holdout"` by default (GitHub Issues queue for this-repo work during the narrow trial).

See `eval/harness-pack/README.md` and `docs/superpowers/specs/2026-12-15-qa-no-regression-leverage-design.md`.
