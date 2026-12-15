---
title: "QA leverage: holdout + verify job + harness pack"
author: Froy001
date: 2026-12-15
branch: feature/qa-no-regression-leverage
id: l-15d6c318
scope: repo
status: active
src: agent
touches:
  - docs/superpowers/specs/2026-12-15-qa-no-regression-leverage-design.md
---

## Decided
Highest-leverage QA slice for the factory: product holdout (attachment / Holdout when, hidden from CODE GEN), authoritative holdout in a read-only verify job before path-gate-only publish, and a this-repo harness pack with train/holdout baseline gate (Δ 0.05).

## Tried and ruled out
Authoritative holdout inside the publish job (write token + boot). Empty scored holdout set passing the gate. Treating fenced/nested Holdout when as out of scope for strip.

## Watch out
Strip must end at same-or-higher ATX level and ignore fences. Parent control plane must say verify→PUBLISH, not build→publish. Require GitHub check name harness-pack on main once the workflow is live. v1 stub does not move zero_regression_rate.

In the code: docs/superpowers/specs/2026-12-15-qa-no-regression-leverage-design.md, src/holdout/, src/harness-pack/, eval/harness-pack/
