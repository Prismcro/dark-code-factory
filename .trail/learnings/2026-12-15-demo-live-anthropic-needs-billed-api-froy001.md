---
title: Demo live Anthropic needs billed API credits
author: Froy001
date: 2026-12-15
branch: feature/dcf-control-plane
id: l-c61cfa37
scope: repo
status: active
src: agent
touches:
  - docs/environment-variables.md
  - docs/superpowers/plans/2026-12-15-demo-per-role-models.md
  - src/demo/provider.ts
  - test/demo/provider.test.ts
---

## Decided
Per-role demo models are wired (writer `claude-haiku-5-5`, reviewer `claude-sonnet-5-5`, provider `anthropic`, `ANTHROPIC_API_KEY` on factory Actions). A start comment that prints those model ids proves selection before the first complete() call. A non-stub end-to-end smoke requires a billed Anthropic key.

## Tried and ruled out
Expecting a zero-balance Anthropic key to complete writer/reviewer calls. Loading the demo workflow from `main` when the harness lives on `feature/dcf-control-plane`.

## Watch out
Keep the factory default branch on the branch that carries `demo-ready-for-agent.yml`. After credits are available, re-label the smoke Issue `ready-for-agent`.

In the code: src/demo/provider.ts resolveDemoModel; Actions vars DCF_DEMO_*; Issue #17 crash path.
