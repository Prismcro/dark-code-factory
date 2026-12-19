# Issue-driven demo harness Implementation Plan

**Superseded 2026-12-19** — implementation removed; see [2026-12-19-shopup-only-factory-design.md](../specs/2026-12-19-shopup-only-factory-design.md).

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Demonstrable Issue → `ready-for-agent` → unattended build → PR on `dcf-demo-target` → clean-context review → bounded rework on REQUEST_CHANGES → re-review → human handoff, with pluggable LLM and Issue/PR traceability.

**Architecture:** GitHub Actions on the factory repo orchestrates writer (unified diffs), formal reviewer (APPROVE / REQUEST_CHANGES), and a rework loop (same branch, review-body-only context, max 2 reworks). Edit target is a throwaway non-factory repo. ShopUp product intake is unchanged.

**Tech Stack:** TypeScript (Node strip-types, same as `src/registry/`), GitHub Actions, GitHub REST via `octokit` or `gh`, pluggable HTTP provider for Anthropic/OpenAI-shaped chat completions.

**Spec:** [docs/superpowers/specs/2026-12-15-issue-driven-demo-harness-design.md](../specs/2026-12-15-issue-driven-demo-harness-design.md)

## Global Constraints

- Never use `Prismcro/dark-code-factory` as the **edit** target (AG1).
- Start only on `ready-for-agent` per builder calls §9 in the spec.
- Provider selected by env (`DCF_DEMO_PROVIDER`); no vendor coding-agent-only architecture (AG3).
- Document any new secrets in `docs/environment-variables.md`.
- Keep control-plane G1/N2/N5 and ShopUp claim loop untouched.

## Review Focus

- Issue body missing Done when / Allowed paths → escalate comment, no PR.
- Model returns a diff touching paths outside Allowed paths → fail run, no PR.
- Re-label while a run is in progress → concurrency cancels/supersedes; no two live writers.
- Second run after failure closes prior open demo PR for that Issue before opening a new one.
- Reviewer job must not receive writer transcript / raw `complete` history as input.
- Rework must not receive the original writer transcript — only review body + diff + Issue plan.
- After 2 failed reworks, workflow stops and hands the person a PR still marked REQUEST_CHANGES (no silent APPROVE).
- Workflow must not exit “success handoff” without at least one formal PR review.

## File map

| Path | Responsibility |
| --- | --- |
| `src/demo/provider.ts` | `complete()` + provider switch |
| `src/demo/parseIssue.ts` | Extract plain-words, Done when, Allowed paths, `cmd:` lines |
| `src/demo/applyDiff.ts` | Apply/validate unified diffs; path gate |
| `src/demo/runId.ts` | Allocate `run_id`, branch name `dcf/<issue>/<run_id>` |
| `src/demo/rework.ts` | Build rework writer messages from review body + diff + plan |
| `src/demo/reviewLoop.ts` | Orchestrate review → rework → review with budget |
| `test/demo/*.test.ts` | Unit tests for parse, apply, path gate, provider stub, review loop |
| `.github/workflows/demo-ready-for-agent.yml` | Trigger, concurrency, writer + review/rework loop jobs |
| `docs/environment-variables.md` | New demo secrets |
| `docs/agents/issue-tracker.md` | One short subsection: demo harness vs agent pickup |
| External: `Prismcro/dcf-demo-target` | Seed repo (operator create; plan Task 1 documents contents) |

---

### Task 1: Demo target seed + parse Issue contract (tracer foundation)

**Files:**
- Create: `src/demo/parseIssue.ts`
- Create: `test/demo/parseIssue.test.ts`
- Modify: `docs/environment-variables.md` (stub section for upcoming secrets)
- Operator (documented in task commit message / `docs/demo-target.md` short file): create `Prismcro/dcf-demo-target` with minimal `package.json`, `src/index.js` (or `.ts`), and `test/` that `npm test` passes

**Interfaces:**
- Produces: `parseIssueBody(body: string) -> { ok: true, doneWhen: string, allowedPaths: string[], cmds: string[] } | { ok: false, reason: string }`
- Consumes: nothing

- [ ] **Step 1: Write the failing test** `test_parseIssue_requires_done_when_and_paths`

```ts
import assert from "node:assert/strict"
import test from "node:test"
import { parseIssueBody } from "../../src/demo/parseIssue.ts"

test("parseIssue_requires_done_when_and_paths", () => {
  const bad = parseIssueBody("just a title dump")
  assert.equal(bad.ok, false)
  const good = parseIssueBody(`### In plain words
**Problem:** x
**Solution:** y
**Done when:** npm test exits 0

Allowed paths: src/**, test/**

cmd: npm test
`)
  assert.equal(good.ok, true)
  if (good.ok) {
    assert.match(good.doneWhen, /npm test/)
    assert.deepEqual(good.allowedPaths, ["src/**", "test/**"])
    assert.deepEqual(good.cmds, ["npm test"])
  }
})
```

- [ ] **Step 2: Run test to verify it fails**

Run: `node --experimental-strip-types --test test/demo/parseIssue.test.ts`  
Expected: FAIL module not found / parseIssueBody not defined

- [ ] **Step 3: Implement `parseIssueBody` in `src/demo/parseIssue.ts`**

Defaults if Allowed paths omitted: `["src/**", "test/**", "README.md"]` (spec). Reject if Done when missing.

- [ ] **Step 4: Run test to verify it passes**

Run: `node --experimental-strip-types --test test/demo/parseIssue.test.ts`  
Expected: PASS

- [ ] **Step 5: Add `docs/demo-target.md`** describing one-time create of `Prismcro/dcf-demo-target` (public or private under owner), seed layout, App/PAT install, and that first workflow fail-with-comment is expected until secrets exist

- [ ] **Step 6: Commit**

```bash
git add src/demo/parseIssue.ts test/demo/parseIssue.test.ts docs/demo-target.md docs/environment-variables.md
git commit -m "feat(demo): parse Issue body contract for ready-for-agent harness"
```

---

### Task 2: Diff apply + path gate

**Files:**
- Create: `src/demo/applyDiff.ts`
- Create: `test/demo/applyDiff.test.ts`

**Interfaces:**
- Consumes: `allowedPaths: string[]` from Task 1
- Produces: `applyUnifiedDiff(root: string, diff: string, allowedPaths: string[]) -> { ok: true, files: string[] } | { ok: false, reason: string }`

- [ ] **Step 1: Write failing tests** `test_apply_rejects_outside_allowed_paths`, `test_apply_writes_file_inside_allowed`

Use a temp directory; a diff that touches `../secrets` or `infra/x` must fail; a diff adding `src/hello.js` must succeed.

- [ ] **Step 2: Run tests — expect FAIL**

Run: `node --experimental-strip-types --test test/demo/applyDiff.test.ts`

- [ ] **Step 3: Implement `applyUnifiedDiff`**

Parse changed paths from the diff; match against globs (use a tiny matcher or `minimatch` only if already a dependency — prefer zero new deps: prefix/glob subset sufficient for `src/**`). Apply with a well-known approach (e.g. `git apply` in the worktree, or manual hunk apply). Prefer `git apply --check` then `git apply` when `root` is a git worktree.

- [ ] **Step 4: Run tests — expect PASS**

- [ ] **Step 5: Commit**

```bash
git add src/demo/applyDiff.ts test/demo/applyDiff.test.ts
git commit -m "feat(demo): apply unified diffs with path gate"
```

---

### Task 3: Provider stub + writer prompt assembly

**Files:**
- Create: `src/demo/provider.ts`
- Create: `src/demo/writer.ts`
- Create: `test/demo/writer.test.ts`

**Interfaces:**
- Produces: `complete(req: { system: string, messages: { role: string, content: string }[], model: string }) -> Promise<{ text: string, usage?: unknown }>`
- Produces: `buildWriterMessages(issue: ParsedIssue, treeListing: string) -> { system: string, messages: ... }`
- Produces: `extractDiffs(modelText: string) -> string[]` (fenced `diff` / `patch` blocks)

- [ ] **Step 1: Write failing test** `test_extract_diffs_from_fenced_blocks` and `test_provider_env_selects_stub`

Stub provider when `DCF_DEMO_PROVIDER=stub` returns a fixed diff for tests.

- [ ] **Step 2: Run — expect FAIL**

- [ ] **Step 3: Implement provider + extractDiffs + buildWriterMessages**

Live providers: at least one of `anthropic` or `openai` HTTP; unimplemented provider throws a clear error. Stub for CI.

- [ ] **Step 4: Run — expect PASS**

- [ ] **Step 5: Commit**

```bash
git add src/demo/provider.ts src/demo/writer.ts test/demo/writer.test.ts
git commit -m "feat(demo): pluggable complete() provider and writer prompts"
```

---

### Task 4: CLI entry — one local dry-run of writer loop

**Files:**
- Create: `src/demo/runWriter.ts` (or `scripts/demo-writer.ts`)
- Create: `test/demo/runWriter.test.ts` (temp git repo + stub provider)
- Modify: `package.json` if needed for a `"demo:writer"` script
- Modify: `docs/environment-variables.md` — `DCF_DEMO_PROVIDER`, `DCF_DEMO_MODEL`, API key names, `DCF_DEMO_TARGET_REPO` (`owner/dcf-demo-target`)

**Interfaces:**
- Produces: `runWriterOnce(opts: { issueBody: string, worktree: string, maxRounds: number }) -> Promise<{ ok: true, files: string[] } | { ok: false, reason: string }>`  
  Loops: complete → extractDiffs → apply; stop on success with tests or after `maxRounds` (3).

- [ ] **Step 1: Failing test** with stub provider that returns a valid diff; assert file appears and path gate enforced

- [ ] **Step 2: Implement `runWriterOnce` + invoke default test command `npm test` in worktree**

- [ ] **Step 3: Tests PASS**

- [ ] **Step 4: Commit**

```bash
git add src/demo/runWriter.ts test/demo/runWriter.test.ts docs/environment-variables.md package.json
git commit -m "feat(demo): local writer loop with stub provider"
```

---

### Task 5: Reviewer pure function + formal review payload

**Files:**
- Create: `src/demo/reviewer.ts`
- Create: `test/demo/reviewer.test.ts`

**Interfaces:**
- Produces: `buildReviewerMessages(opts: { issueBody: string, diff: string, testOutput: string }) -> { system, messages }`  
  System text must forbid using any writer transcript (none is passed).
- Produces: `parseReviewDecision(text: string) -> { event: "APPROVE" | "REQUEST_CHANGES", body: string }`

- [ ] **Step 1: Failing tests** for parse of `DECISION: APPROVE` / `DECISION: REQUEST_CHANGES` lines

- [ ] **Step 2: Implement**

- [ ] **Step 3: PASS + commit**

```bash
git add src/demo/reviewer.ts test/demo/reviewer.test.ts
git commit -m "feat(demo): clean-context reviewer decision parser"
```

---

### Task 6: Rework messages + review/rework loop (budget)

**Files:**
- Create: `src/demo/rework.ts`
- Create: `src/demo/reviewLoop.ts`
- Create: `test/demo/reviewLoop.test.ts`

**Interfaces:**
- Consumes: `parseReviewDecision`, `buildReviewerMessages` (Task 5); `runWriterOnce`-style apply/test helpers (Task 4); `complete` (Task 3)
- Produces: `buildReworkMessages(opts: { issueBody: string, diff: string, reviewBody: string }) -> { system, messages }`  
  Must include review body + diff + plan; must **not** accept or forward a writer transcript parameter.
- Produces: `runReviewReworkLoop(opts: { …, maxReworkRounds: 2, review: Fn, rework: Fn }) -> Promise<{ status: "approved" | "changes_exhausted" | "failed", rounds: number }>`  
  Sequence: review → if REQUEST_CHANGES and rounds &lt; max then rework+push+review again → else stop. Never returns `approved` without a successful APPROVE parse.

- [ ] **Step 1: Failing tests**

  - `test_rework_messages_include_review_not_writer_transcript`
  - `test_loop_approves_on_first_approve`
  - `test_loop_reworks_once_then_approves`
  - `test_loop_exhausts_after_two_reworks_still_request_changes`

  Use stub `review` / `rework` functions; assert call counts and final status.

- [ ] **Step 2: Run — expect FAIL**

- [ ] **Step 3: Implement `buildReworkMessages` + `runReviewReworkLoop`** (`maxReworkRounds` default **2**)

- [ ] **Step 4: PASS + commit**

```bash
git add src/demo/rework.ts src/demo/reviewLoop.ts test/demo/reviewLoop.test.ts
git commit -m "feat(demo): review and rework loop with budget"
```

---

### Task 7: GitHub Actions workflow (label → PR → review → rework)

**Files:**
- Create: `.github/workflows/demo-ready-for-agent.yml`
- Modify: `docs/agents/issue-tracker.md` — subsection “Demo harness (automatic)” including review/rework
- Modify: `README.md` — one line under What’s next / Tracker pointing at the demo harness spec

**Interfaces:**
- Workflow inputs from `github.event.issue`
- Jobs: `writer` then `review_rework` (loop in one job or composite steps)
- Concurrency: `demo-issue-${{ github.event.issue.number }}`

- [ ] **Step 1: Add workflow** triggered on `issues: [labeled, opened]` with guards for `ready-for-agent`

Writer: checkout factory (scripts) + clone target; `runWriterOnce`; push `dcf/<n>/<run_id>`; open PR on **target**; comment on **factory** Issue (start + PR URL). Close prior open PRs for same Issue marker (`dcf-issue: <n>` in body).

Review/rework: run `runReviewReworkLoop` — each review submits formal PR review; each rework pushes commits and comments “rework N” on Issue + PR; on APPROVE comment “ready for your merge”; on exhausted budget comment that the person should take over with outstanding REQUEST_CHANGES.

- [ ] **Step 2: Document required secrets** in `docs/environment-variables.md` and `docs/demo-target.md`

- [ ] **Step 3: Manual verification checklist** in `docs/demo-target.md`: Issue → label → PR → at least one formal review; optional path that forces REQUEST_CHANGES then one rework (stub or live)

- [ ] **Step 4: Commit**

```bash
git add .github/workflows/demo-ready-for-agent.yml docs/agents/issue-tracker.md README.md docs/environment-variables.md docs/demo-target.md
git commit -m "feat(demo): Actions workflow with review and rework loop"
```

---

### Task 8: End-to-end stub proof in CI (no live model)

**Files:**
- Create: `test/demo/e2e-stub.test.ts` or a `scripts/demo-e2e-stub.ts` invoked from workflow `workflow_dispatch` / `pull_request` on factory
- Modify: `.github/workflows/demo-ready-for-agent.yml` or add `demo-ci.yml` that runs unit tests + e2e stub on PRs to factory

**Interfaces:**
- Stub provider + temp git repo; assert path gate + review parser + **reviewLoop** budget behavior green without live secrets

- [ ] **Step 1: Failing CI entry that runs `node --experimental-strip-types --test test/demo/*.test.ts`**

- [ ] **Step 2: Ensure all demo unit tests pass under that command** (including Task 6 loop tests)

- [ ] **Step 3: Commit**

```bash
git add test/demo .github/workflows
git commit -m "test(demo): CI runs demo unit tests including review loop"
```

---

## Self-review (plan vs spec)

| Spec requirement | Task |
| --- | --- |
| G1 label start | Task 7 |
| G2 tracer Issue→PR→review→rework | Tasks 4–7 |
| G3 traceability (incl. review/rework comments) | Task 7 |
| G4 clean-context review + rework inputs | Tasks 5–6 |
| G5 pluggable provider | Task 3 |
| G6 review + rework first-class | Tasks 6–7 |
| A.2 non-factory target | Tasks 1, 7 |
| B.2 human label signature | Task 7 guards; planning assist out-of-band OK |
| Builder calls 1–10 | Tasks 2–7 |
