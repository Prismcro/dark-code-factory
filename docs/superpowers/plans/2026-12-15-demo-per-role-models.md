# Demo per-role models Implementation Plan

**Superseded 2026-12-19** for issue-driven live runs; per-role model vars remain for Vertex smoke.

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Close the live demo cycle with Anthropic wired and separate writer/reviewer model ids.

**Architecture:** One `DCF_DEMO_PROVIDER`; `resolveDemoModel(role)` reads `DCF_DEMO_WRITER_MODEL` / `DCF_DEMO_REVIEWER_MODEL`, then `DCF_DEMO_MODEL`, then provider defaults. Rework uses writer model.

**Tech stack:** Existing `src/demo/provider.ts`, Actions vars/secrets, Anthropic Messages API.

---

### Task 1: Model resolution

**Files:** `src/demo/provider.ts`, `test/demo/provider.test.ts`

- [x] Test: writer → WRITER_MODEL, reviewer → REVIEWER_MODEL, fallback chain
- [x] Implement `resolveDemoModel` + export defaults `claude-haiku-5-5` / `claude-sonnet-5-5` for anthropic

### Task 2: Wire harness + workflow + docs

**Files:** `scripts/demo-harness.ts`, `src/demo/runWriter.ts`, `.github/workflows/demo-ready-for-agent.yml`, docs

- [x] Pass role models into writer / reviewer / rework `complete()` calls
- [x] Env vars in workflow; update env + demo-target docs

### Task 3: Operator live close

- [x] Set `ANTHROPIC_API_KEY`, provider `anthropic`, per-role model vars
- [ ] Smoke Issue → ready-for-agent; confirm non-stub behavior in comments (blocked: Anthropic account credit balance too low — Issue #17)
