# QA No-Regression Leverage Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ship product holdout contracts (registry + claim matching + strip + stage decisions), a verify-job contract that keeps publish code-free, and a harness-pack CI gate with train/holdout baseline scoring for this-repo harness and self-tune changes.

**Architecture:** Pure TypeScript contracts in `src/` extend the existing registry style (`node:test`, no network). Live Worker/OIDC/Actions job bodies are specified as typed stage decisions and a documented three-job ladder; the runnable deliverable in this repo is `eval/harness-pack/` plus CI. Product holdout execution against a real target lands when the build/verify Actions exist — this plan locks the decision functions those jobs must call.

**Tech Stack:** TypeScript on Node `>=22`, `node --experimental-strip-types --test`, `yaml@2.9.1`, Node ESM for `eval/harness-pack/bin/run-pack.mjs`, GitHub Actions for `harness-pack`.

**Spec:** `docs/superpowers/specs/2026-12-15-qa-no-regression-leverage-design.md`

## Global Constraints

- Parent control plane wins except the approved three-job amendment: build → verify → publish; publish executes no generated code / no holdout.
- Factory repo is never a ShopUp build target (`factory_repo`).
- Holdout evidence is hidden from CODE GEN; retries and CODE REVIEW see failure **names + errors**, not holdout source.
- Authoritative holdout = verify job (read-only token); build HOLDOUT = retry signal only.
- Pack ship gate = **holdout** split vs `baseline.json`; Δ_resolve = 0.05, Δ_regr = 0.05; Δ_cost unset until baseline has cost.
- v1 pack: ≥10 tasks, ≥4 with `split = holdout`; widget fixtures only.
- No new runtime dependencies beyond `yaml@2.9.1` unless a task explicitly adds one (default: none).

## Review Focus

- Duplicate holdout attachments make claim files unavailable even when spec/plan are fine — Task 1.
- Attachment wins over `Holdout when`; stripped architecture must not still contain the heading body — Task 2.
- Command not in `holdout_checks` (and not a bare HTTP check shape) is refused — Task 2.
- Build HOLDOUT fail → retry; verify HOLDOUT fail → escalate no retry; publish must not expose a holdout entrypoint — Task 3.
- Train-only score rise with holdout drop fails the pack gate — Task 4.

## File structure

- `src/registry/types.ts` — extend `RunBlock`, `TicketRole`, `TicketFiles` for optional holdout.
- `src/registry/project.ts` — parse `run.holdout_checks`.
- `src/registry/plan.ts` — match optional holdout attachment name.
- `src/holdout/markdown.ts` — strip / extract `Holdout when`; resolve attachment vs heading.
- `src/holdout/commands.ts` — validate holdout lines against allowlist / HTTP shape.
- `src/holdout/stages.ts` — pure outcomes for build HOLDOUT, verify HOLDOUT, publish contract.
- `src/holdout/codegen.ts` — architecture text prepared for CODE GEN (stripped).
- `eval/harness-pack/**` — tasks, baseline, runner.
- `test/holdout*.test.ts`, `test/harness-pack.test.ts` — contract tests.
- `.github/workflows/harness-pack.yml` — CI.
- `docs/agents/holdout-and-harness-pack.md` — operator notes.
- Amend note on three-job ladder in `docs/superpowers/specs/2026-10-25-dcf-control-plane-design.md` (short additive section; parent remains source of truth otherwise).

---

### Task 1: Registry `holdout_checks` + optional holdout file match

**Files:**
- Modify: `src/registry/types.ts`
- Modify: `src/registry/project.ts`
- Modify: `src/registry/plan.ts`
- Modify: `test/fixture.ts`
- Modify: `test/registry.test.ts`

**Interfaces:**
- Consumes: existing `acceptProject`, `matchTicketFiles`
- Produces:
  - `RunBlock.holdout_checks: string[]` (default `[]`)
  - `TicketRole` includes `"holdout"`
  - `TicketFiles` when ok: `{ status: "ok"; spec: string; architecture: string; holdout: string | null }`
  - `matchTicketFiles`: zero holdout names → `holdout: null`; one → that name; more than one → `unavailable` with `files` including `"holdout"` (spec/architecture rules unchanged)

- [ ] **Step 1: Write the failing tests**

In `test/registry.test.ts` (and fixture YAML as needed):

1. `acceptProject` on YAML with `holdout_checks: ["npm run holdout"]` → `run.holdout_checks` equals that list; omitted key → `[]`.
2. Empty string in `holdout_checks` → `project_malformed`.
3. Unknown run key still `project_malformed`.
4. `matchTicketFiles(["a-spec.md", "b-plan.md"])` → `holdout: null`.
5. `matchTicketFiles(["a-spec.md", "b-plan.md", "acc-holdout.md"])` → `holdout: "acc-holdout.md"`.
6. Two holdout names → `unavailable` including `"holdout"`.
7. Name containing `holdout` and `spec` is not a holdout role (same mutual-exclusion spirit as spec/plan).

Update the existing deepEqual on accepted widget project to expect `holdout_checks: []`.

- [ ] **Step 2: Run tests — expect FAIL**

Run: `node --experimental-strip-types --test test/registry.test.ts`  
Expected: FAIL on missing `holdout_checks` / holdout match behavior.

- [ ] **Step 3: Implement types + `acceptProject` + `matchTicketFiles`**

Add `holdout_checks` to `runKeys` and `runBlock`. Holdout role: `.md` name whose lowercased form includes `holdout` and includes neither `spec` nor `plan`.

- [ ] **Step 4: Run tests — expect PASS**

Run: `node --experimental-strip-types --test test/registry.test.ts`  
Expected: PASS (all existing + new).

- [ ] **Step 5: Commit**

```bash
git add src/registry/types.ts src/registry/project.ts src/registry/plan.ts test/fixture.ts test/registry.test.ts
git commit -m "$(cat <<'EOF'
Add optional holdout_checks and holdout ticket file matching.

EOF
)"
```

---

### Task 2: Holdout markdown resolve + command allowlist

**Files:**
- Create: `src/holdout/markdown.ts`
- Create: `src/holdout/commands.ts`
- Create: `test/holdout-markdown.test.ts`
- Create: `test/holdout-commands.test.ts`

**Interfaces:**
- Consumes: `holdout_checks: readonly string[]`
- Produces:
  - `extractHoldoutWhen(architectureMarkdown: string): string | null` — body under exact heading `Holdout when` (ATX `## Holdout when` or `# Holdout when`); null if absent
  - `stripHoldoutWhen(architectureMarkdown: string): string` — removes that heading and its body through the next same-or-higher ATX heading
  - `resolveHoldoutMarkdown(input: { attachment: string | null; architectureMarkdown: string }): { source: "attachment" | "heading" | "none"; markdown: string; ignoredHeading: boolean }` — attachment non-null wins; `ignoredHeading` true when both present
  - `parseHoldoutLines(markdown: string): string[]` — non-empty trimmed lines that are not headings
  - `HttpHoldoutCheck = { kind: "http"; path: string }` (`path` starts with `/`)
  - `CommandHoldoutCheck = { kind: "command"; command: string }`
  - `validateHoldoutCommands(lines: readonly string[], holdoutChecks: readonly string[]): { ok: true; checks: Array<HttpHoldoutCheck | CommandHoldoutCheck> } | { ok: false; refusal: { code: "holdout_command_not_allowed"; line: string } }` — a line is allowed if it equals an allowlist entry **or** matches HTTP shape `HTTP <path>` / `http <path>` (path must start with `/`)

- [ ] **Step 1: Write the failing tests**

Cover: extract/strip round-trip; attachment wins + `ignoredHeading`; empty → `source: "none"`; allowlisted command ok; unknown command refused; `HTTP /health` ok; `HTTP health` refused; strip leaves other sections.

- [ ] **Step 2: Run — expect FAIL**

Run: `node --experimental-strip-types --test test/holdout-markdown.test.ts test/holdout-commands.test.ts`

- [ ] **Step 3: Implement `src/holdout/markdown.ts` and `src/holdout/commands.ts`**

- [ ] **Step 4: Run — expect PASS**

- [ ] **Step 5: Commit**

```bash
git add src/holdout test/holdout-markdown.test.ts test/holdout-commands.test.ts
git commit -m "$(cat <<'EOF'
Add holdout markdown resolve and command allowlist checks.

EOF
)"
```

---

### Task 3: Build / verify / publish stage decisions + CODE GEN strip

**Files:**
- Create: `src/holdout/stages.ts`
- Create: `src/holdout/codegen.ts`
- Create: `test/holdout-stages.test.ts`
- Create: `test/holdout-codegen.test.ts`
- Modify: `docs/superpowers/specs/2026-10-25-dcf-control-plane-design.md` — short additive subsection under the build ladder documenting verify between build and publish (link to the QA leverage design); do not rewrite unrelated parent text.

**Interfaces:**
- Consumes: Task 2 resolve/validate results
- Produces:
  - `HoldoutStageResult = { passed: boolean; summary: string; failureNames: string[]; errorOutput: string }`
  - `decideBuildHoldout(result: HoldoutStageResult): { next: "code_review" } | { next: "retry_code_gen"; spendExecutionRetry: true; context: { failureNames: string[]; errorOutput: string } }` — empty holdout (no checks) treated as `{ passed: true, ... }` → `code_review`
  - `decideVerifyHoldout(result: HoldoutStageResult): { next: "publish" } | { next: "escalate"; spendExecutionRetry: false; reason: string }`
  - `PublishJobContract = { mayBootTarget: false; mayRunHoldout: false; mayRunChecks: false; runsPathGate: true }` exported constant `publishJobContract`
  - `prepareCodeGenArchitecture(architectureMarkdown: string): string` — `stripHoldoutWhen` only (for now)

- [ ] **Step 1: Write the failing tests**

1. Build fail → `retry_code_gen` + `spendExecutionRetry: true`; context has names/errors, not a field carrying full holdout source.
2. Build pass → `code_review`.
3. Verify fail → `escalate` + `spendExecutionRetry: false`.
4. Verify pass → `publish`.
5. `publishJobContract.mayRunHoldout === false` (and boot/checks false).
6. `prepareCodeGenArchitecture` removes `Holdout when` body.

- [ ] **Step 2: Run — expect FAIL**

Run: `node --experimental-strip-types --test test/holdout-stages.test.ts test/holdout-codegen.test.ts`

- [ ] **Step 3: Implement stages + codegen + parent ladder note**

- [ ] **Step 4: Run — expect PASS**

- [ ] **Step 5: Commit**

```bash
git add src/holdout/stages.ts src/holdout/codegen.ts test/holdout-stages.test.ts test/holdout-codegen.test.ts docs/superpowers/specs/2026-10-25-dcf-control-plane-design.md
git commit -m "$(cat <<'EOF'
Add holdout stage decisions and CODE GEN architecture strip.

EOF
)"
```

---

### Task 4: Harness pack scoring + baseline gate (tracer for pack)

**Files:**
- Create: `eval/harness-pack/lib/score.mjs` (or `.ts` imported via strip-types from tests — **Call:** use `.ts` under `src/harness-pack/` if that matches repo style better; keep runner thin). Prefer: `src/harness-pack/score.ts` + `src/harness-pack/baseline.ts` + `eval/harness-pack/` for data only.
- Create: `test/harness-pack.test.ts`
- Create: `eval/harness-pack/baseline.json` (initial zeros / perfect stub — updated in Task 5 after real tasks)
- Create: `eval/harness-pack/README.md` (pathset, deltas, how to bump baseline)

**Interfaces:**
- Consumes: nothing from holdout modules (independent)
- Produces:
  - `TaskResult = { taskId: string; split: "train" | "holdout"; resolved: boolean; regression: boolean }`
  - `SplitMetrics = { resolve_rate: number; zero_regression_rate: number }`
  - `aggregateSplit(results: readonly TaskResult[], split: "train" | "holdout"): SplitMetrics`
  - `Baseline = { deltas: { resolve: number; regression: number }; train: SplitMetrics; holdout: SplitMetrics }`
  - `compareToBaseline(current: { train: SplitMetrics; holdout: SplitMetrics }, baseline: Baseline): { ok: true } | { ok: false; reasons: string[] }` — fail only on **holdout** drops beyond `baseline.deltas.resolve` / `.regression` (defaults 0.05 if missing in file — prefer requiring them in JSON)

- [ ] **Step 1: Write the failing tests**

1. Aggregate 4 holdout tasks: 3 resolved, 1 regression among resolved set → exact rates.
2. Current holdout resolve_rate 0.90 vs baseline 1.00 with Δ 0.05 → `ok: false`.
3. Train drop alone with holdout flat → `ok: true`.
4. Holdout zero_regression_rate drop beyond Δ → `ok: false`.

- [ ] **Step 2: Run — expect FAIL**

Run: `node --experimental-strip-types --test test/harness-pack.test.ts`

- [ ] **Step 3: Implement score + baseline compare; write README pathset (`src/`, `eval/harness-pack/`, future factory workflow paths under `.github/workflows/`)**

- [ ] **Step 4: Run — expect PASS**

- [ ] **Step 5: Commit**

```bash
git add src/harness-pack eval/harness-pack/README.md eval/harness-pack/baseline.json test/harness-pack.test.ts
git commit -m "$(cat <<'EOF'
Add harness-pack metrics and holdout baseline gate.

EOF
)"
```

---

### Task 5: Pack tasks, stub runner, npm script, CI, agent doc

**Files:**
- Create: `eval/harness-pack/tasks/<id>/{instruction.md,task.toml,environment/.gitkeep,tests/verify.mjs}` × ≥10 (≥4 `split = "holdout"` in `task.toml`)
- Create: `eval/harness-pack/bin/run-pack.mjs`
- Create: `src/harness-pack/stub-agent.ts` — deterministic stub: reads instruction; for tasks marked `expect = "pass"` in task.toml applies a known-good marker file the verifier accepts; for `expect = "fail-plausible"` writes a wrong marker so hidden tests fail (Legacy-Bench lesson). **No LLM calls in v1.**
- Modify: `package.json` — scripts `"harness-pack": "node eval/harness-pack/bin/run-pack.mjs"` and ensure `test` still runs `test/*.test.ts`
- Create: `.github/workflows/harness-pack.yml` — on pull_request paths for the README pathset; job name / check name `harness-pack`; steps: checkout, `npm ci`, `npm run harness-pack`
- Create: `docs/agents/holdout-and-harness-pack.md` — how to write `Holdout when`, holdout attachment naming, bumping baseline only after holdout improves
- Modify: `eval/harness-pack/baseline.json` — set from a real `npm run harness-pack` on mainline after tasks exist
- Modify: `AGENTS.md` — one line pointing at the new agent doc

**Interfaces:**
- Consumes: `aggregateSplit`, `compareToBaseline` from Task 4
- Produces: CLI exit 0 iff holdout passes baseline; prints JSON summary on stdout

- [ ] **Step 1: Write failing integration test or runner dry assertion**

Add `test/harness-pack-runner.test.ts` that invokes scoring on a fixture task list simulating stub outcomes: includes one plausible-wrong task that must count as unresolved or regression; baseline compare fails if holdout resolve forced down.

(Alternatively: keep unit coverage in Task 4 and make Step 1 here “add a test that `parseTaskToml` reads split/expect” — prefer one test that `runPackOnce` over a tiny temp dir fails closed.)

- [ ] **Step 2: Run — expect FAIL**

- [ ] **Step 3: Implement ≥10 tasks, stub agent, runner, CI, docs; set baseline from a green local pack run**

At least one holdout task must be `expect = "fail-plausible"` so the stub “wrong” path is exercised and the verifier rejects it (pack still passes overall because that task’s unresolved state is what’s expected in scoring — **Call:** score `resolved: false` for that task without treating it as a baseline regression failure; document in README that `fail-plausible` tasks expect `resolved: false`).

Clarify in README: baseline is computed only from tasks where `expect = "pass"`, OR include fail-plausible in denominator with resolved=false as success-of-intent. **Call (plan locks):** `expect = "pass"` tasks contribute to resolve_rate; `expect = "fail-plausible"` tasks must stay unresolved (if stub/agent resolves them, that is a pack failure). Implement `evaluateTaskExpectation(expect, resolved)` accordingly and test it.

- [ ] **Step 4: Run full suite + harness-pack — expect PASS**

Run:
```bash
node --experimental-strip-types --test test/*.test.ts
npm run harness-pack
```
Expected: all tests PASS; harness-pack exit 0.

- [ ] **Step 5: Commit**

```bash
git add eval/harness-pack src/harness-pack package.json .github/workflows/harness-pack.yml docs/agents/holdout-and-harness-pack.md AGENTS.md test/harness-pack-runner.test.ts
git commit -m "$(cat <<'EOF'
Add harness-pack tasks, stub runner, CI, and operator docs.

EOF
)"
```

---

## Self-review (author)

| Spec area | Task |
| --- | --- |
| A.1–A.2 registry + match | Task 1 |
| A.1 markdown / commands | Task 2 |
| A.3–A.6 stages + strip + publish contract | Task 3 |
| B + C pack / self-tune gate | Tasks 4–5 |
| Parent three-job note | Task 3 |
| Operator docs | Task 5 |

No separate plan for self-tune: it is the holdout half of the pack gate (Task 4–5) plus docs.

---

## Execution handoff

Plan complete and saved to `docs/superpowers/plans/2026-12-15-qa-no-regression-leverage.md`. Please review the plan. Which execution approach would you prefer?

- **Subagent-driven** — A fresh subagent implements each task and a fresh reviewer checks it before the next one starts, then a whole-branch review at the end. Most thorough; costs a fresh context per task and per review.
- **Native** — I implement every task myself in this session, then one fresh reviewer on the most capable model checks the whole branch. Cheapest and fastest; no independent review until the end.

**For this plan I recommend Native**, because the five tasks are tightly sequenced pure-TS contracts in one small repo surface, and mid-task interface drift would cost more with subagent handoffs than a single-session implementer plus final review. Does the plan capture what you want, and which approach should we use?
