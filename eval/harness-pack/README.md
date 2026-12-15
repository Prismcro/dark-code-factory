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

## CI and branch protection

Once this workflow exists, require the GitHub check named exactly `harness-pack` on `main` before merge.

## Regression rate in v1

The stub runner sets `regression: false` for every scored task. v1 CI therefore gates **resolve_rate** (and expectation checks) in practice; `zero_regression_rate` stays at 1 until a verifier signals regression separately.

## Local

```bash
npm run harness-pack
```
