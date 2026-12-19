---
title: dspy.ts not the factory QA or self-tune path
author: Froy001
date: 2026-12-16
branch: feature/dcf-control-plane
id: l-49f281a5
scope: repo
status: active
src: agent
touches:
  - src/demo/writer.ts
  - src/harness-pack/score.ts
  - docs/superpowers/specs/2026-12-15-qa-no-regression-leverage-design.md
---

## Decided
Reject adopting `dspy.ts` (or a TS DSPy port) as the near-term path for factory QA or continuous improvement. QA and self-tune already mean product holdout + harness pack + holdout-gated prompt/lesson changes (GEPA *split discipline* without a DSPy runtime). Demo writer/reviewer stay hand-rolled `complete()` prompts until the pack runs a real LLM agent and holdout metrics show prompt pain.

## Tried and ruled out
Treating research citations of DSPy/GEPA as a mandate to install `dspy.ts`. Using an optimizer library as the QA mechanism itself. Baking a community TS port into CI while the harness pack still scores a stub agent.

## Watch out
If automated prompt compile is revisited later, gate it on holdout `compareToBaseline` only; prefer a thin offline spike (Python DSPy or a bake-off vs `@ax-llm/ax` / `@ts-dspy/core`) over committing to `dspy.ts` — low npm adoption, audit/transitive debt, and GEPA parity uncertainty vs Stanford DSPy.

In the code:
- Incumbent prompts: `src/demo/writer.ts`, `reviewer.ts`, `provider.ts` `complete()`
- Ship gate: `eval/harness-pack/` + `src/harness-pack/score.ts` `compareToBaseline`
- Spec: `docs/superpowers/specs/2026-12-15-qa-no-regression-leverage-design.md` (approach 1, N1, AG3, §C)
