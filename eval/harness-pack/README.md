# Harness pack

Frozen tasks that gate changes to this factory’s harness and self-tuning material.

## Pathset (CI must run when any of these change)

- `src/`
- `eval/harness-pack/`
- `.github/workflows/` that implement factory build or this pack

## Splits

- `train` — iterate locally while authoring prompts/lessons.
- `holdout` — **ship gate**. `compareToBaseline` fails the PR if holdout `resolve_rate` or `zero_regression_rate` drops more than `deltas` in `baseline.json` (defaults 0.05).

## Bumping baseline

Only after a measured **holdout** improvement. Never bump from train-only gains.

## Expectations

- `expect = "pass"` — stub/agent must resolve without regression; these tasks feed `resolve_rate` / `zero_regression_rate`.
- `expect = "fail-plausible"` — must stay unresolved; resolving it fails the pack (Legacy-Bench lesson). Not scored in rates; checked via `evaluateTaskExpectation`.

## Local

```bash
npm run harness-pack
```
