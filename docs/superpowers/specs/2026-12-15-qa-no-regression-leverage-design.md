# QA no-regression leverage slice (holdout + harness pack + self-tune holdout)

Date: 2026-12-15

Status: approved (2026-12-15)

Parent: [2026-10-25-dcf-control-plane-design.md](2026-10-25-dcf-control-plane-design.md) (approved). Registry: [2026-10-31-registry-contract-design.md](2026-10-31-registry-contract-design.md). Claim loop: [2026-11-16-claim-loop-design.md](2026-11-16-claim-loop-design.md). Research: [docs/research/2026-12-15-qa-no-regression-self-building-factory.md](../../research/2026-12-15-qa-no-regression-self-building-factory.md). If this file and the parent control-plane disagree, the parent wins.

## Intent

Add the three highest-leverage QA controls from the research so a self-building factory does not celebrate green runs that are wrong, and so changes to the factory harness or its self-tuning material do not silently regress quality.

The three controls:

1. **Product holdout** — acceptance evidence the coding agent never sees during CODE GEN / TEST.
2. **Harness regression pack** — a frozen task pack that gates changes to this factory repository’s harness.
3. **Self-tune holdout** — the same pack’s held-out half gates any change that rewrites prompts, lessons injection, or other self-tuning material.

This slice designs the contracts and where they sit in the existing ladders. It does not implement the full Factory multi-gate E2E/security stack (research #4) and does not lift `factory_repo`.

## Goals

- **G1.** After visible `Done when` / `checks` pass, a separate **HOLDOUT** stage can fail the build using acceptance evidence that was never mounted into the CODE GEN context.
- **G2.** A separate read-only **verify** job re-runs holdout (and boots the app as needed) on the same bundle the publish job will push, so an untrusted build job cannot be the sole reporter of holdout green. Publish stays path-gate + push only (parent trust split).
- **G3.** PRs (or this-repo agent runs) that change harness surfaces must run a frozen **harness pack** and fail closed on pack regression against a pinned baseline.
- **G4.** Changes that only touch self-tuning material (prompts, lesson retrieval/injection, skills that steer coding) must pass the pack’s **held-out** subset; the train subset may be used while authoring those changes but must not be the ship gate.
- **G5.** Keep parent invariants: no factory policy files forced into target repos (**AG4**), factory repo never a build target (`factory_repo`), merge switch still defaults off, human merge remains the default.

## Non-goals

- **N1.** Mutation testing, property/fuzz gates, SWE-CI continuous streams, or Darwin-style self-modifying agent archives (research #7–8, #10, #12–13).
- **N2.** Full black-box product E2E agents and security-agent passes (research #4) as required gates in this slice.
- **N3.** Making the factory repository a registered ShopUp build target.
- **N4.** Replacing clean-context CODE REVIEW or the path gate — those stay; holdout is additive.
- **N5.** Automatic promotion of production failures into the harness pack without a human (or labeled Issue) adding the case.
- **N6.** Guaranteeing holdout content stays secret from anyone with Worker/storage admin access — “hidden from the coding agent” is the bar, not cryptographic secrecy from operators.

## Anti-goals

- **AG1.** Storing the only acceptance tests in the target working tree where CODE GEN can read them (including “deny Read but allow Bash `cat`” theater).
- **AG2.** Treating agent-written tests that pass in TEST as sufficient acceptance when a holdout was configured.
- **AG3.** Shipping a prompt/lesson change because train-subset pack scores improved while holdout scores fell.
- **AG4.** A harness pack that scores only “agent said done” with no independent verifier.
- **AG5.** Expanding `run.checks` so the model chooses holdout commands.

## Constraints

- Parent residual risk remains: the build job is untrusted and can lie. The **verify** job is the enforcer of record for holdout; the publish job remains the enforcer of record for paths (**INV4**). Verify holds no write-scoped installation token and no Claude key.
- This slice **amends the parent workflow shape**: build → verify → publish (three jobs). Publish’s “executes no generated code” rule stays. Verify may boot and run allowlisted holdout checks against the branch under test. Parent wins on every other conflict.
- Holdout commands, like `Done when`, may only name HTTP checks against the job-local URL or entries from a **holdout allowlist** that is not the same list the agent is told to run. **Call:** holdout allowlist lives on the project registry (and/or Worker-stored ticket holdout), never invented by the model.
- Target repositories still hold no factory workflow. Holdout scripts that must live on disk for a run are uploaded by the job from Worker storage into a path outside the agent’s workspace after CODE GEN finishes, or executed only in the verify job (authoritative) / build HOLDOUT (retry signal).
- Harness pack runs in **this** repository’s CI (and optionally local `npm`/`node` scripts). It does not use ShopUp claim against `factory_repo`.
- Pack tasks use Harbor-like shape where useful (instruction + environment + hidden verifier), adapted to DCF fixtures — see Legacy-Bench / Harbor sources in the research doc. **Call:** start with in-repo fixture targets under `eval/harness-pack/`, not live customer repos.
- Token and wall-clock budgets for pack runs are factory settings; a missing budget uses a documented default left to the plan (builder may pick a number once, marked as a call).
- GitHub Issues remain the this-repo agent queue during the narrow trial; harness-pack CI failures are ordinary PR checks, not ShopUp escalations.

## Approaches

Three ways to deliver the research’s “highest next leverage” band were considered:

1. **One design, three controls, shared pack** (chosen). Holdout for product runs; harness pack for factory PRs; self-tune uses the pack’s held-out half. One eval corpus, two consumers. Matches Factory (hidden verifier + co-evolving evals) and GEPA (train/val/holdout) without three parallel inventions.
2. **Holdout only.** Fastest product win; leaves harness self-build blind (research #9 / Don’t Blame the LLM). Rejected as incomplete for a self-building factory.
3. **Harness pack only.** Protects factory repo changes; leaves per-ticket self-bias (research #2 / Legacy-Bench). Rejected as incomplete for ticket→PR quality.

**Partner pick (2026-12-15):** highest next leverage band = research approaches **#2 + #9 + #11**, delivered as approach **1** above.

### Holdout placement options (decision inside the chosen approach)

| Option | Idea | Verdict |
| --- | --- | --- |
| A | Holdout files in target repo, denied by hooks | Rejected — **AG4** / agent bypass (Bash). |
| B | Ticket attachment whose name contains `holdout`; claim stores it; CODE GEN never receives it | **Chosen** for ticket-specific acceptance. |
| C | Project registry `run.holdout_checks` only | **Chosen** as the project-level allowlist and default holdout commands; ticket holdout may refine within that allowlist. |
| D | Skip HOLDOUT in build; only run in publish/verify | Rejected alone — writer gets no retry signal. |
| E | Authoritative holdout inside publish (write token + boot) | Rejected — breaks parent “publish executes no generated code”; write-token exposure; flake Escalate noise. |
| F | Separate read-only **verify** job before publish; build HOLDOUT for retries | **Chosen** (partner 2026-12-15). |

**Partner pick (2026-12-15):** authoritative holdout placement = **F** (option **2** in the builder-check question).

## Design

### A. Product holdout (per target run)

#### A.1 Evidence

At claim, in addition to spec + architecture:

- Optional third markdown attachment: name contains `holdout` and contains neither `spec` nor `plan` (case-insensitive). Zero or one. More than one → same escalate path as duplicate spec/plan (`files_unavailable` / ambiguous role).
- Architecture may include a heading **`Holdout when`** (exact, case-sensitive as a call). Claim **does** parse this heading for holdout (unlike general heading rules for returning to ARCHITECTURE). If both a holdout attachment and `Holdout when` exist, **attachment wins**; the heading is ignored and a status-change note records that. **Call:** builder implements that precedence.

`Holdout when` / holdout file content may only name:

- an HTTP check against the job-local URL, or
- a string that exactly equals one entry in `run.holdout_checks` on the accepted project.

Empty holdout (no attachment, no heading) → HOLDOUT stage is a no-op success. Projects may still define `holdout_checks` for later tickets.

#### A.2 Registry

Extend `run` with:

```yaml
run:
  # ... existing fields ...
  holdout_checks: []   # optional; default []
```

Same validation spirit as `checks`: non-empty strings when present. Sync refuses malformed lists. **Call:** `holdout_checks` and `checks` may overlap in command text; they are still separate allowlists so the agent’s `Done when` cannot silently become the only acceptance.

#### A.3 Build ladder

Insert after TEST, before CODE REVIEW:

```text
CODE GEN → path gate → DYNAMIC ENV → TEST → HOLDOUT → CODE REVIEW
    → verify job (authoritative HOLDOUT) → publish job (path gate + push)
```

- **HOLDOUT (build job)** loads holdout evidence from Worker storage (never from the CODE GEN prompt bundle).
- Runs only allowlisted commands / HTTP checks.
- Failure spends an **execution retry** and returns to CODE GEN with holdout output only (same pattern as TEST failure context — no writer transcript).
- Success records holdout log for CODE REVIEW (reviewer may see holdout **results**, not the holdout script source). **Call:** CODE REVIEW receives holdout pass/fail summary and failing assertion names, not the full holdout file body. CODE GEN retries receive the failing assertion names and error output, not the holdout source file.
- Build HOLDOUT is a **retry signal only**. It is not the enforcer of record.

#### A.4 Verify ladder (authoritative holdout)

New Actions job between a successful build job and publish:

- **Credentials:** read-only installation token (or clone via existing read path); **no** write token; **no** Claude key; **no** ShopUp token. OIDC to Worker allowed for holdout download and status report, same audience rules as other jobs.
- Checks out / receives the **exact bundle** the publish job will push (same artifact or commit the build job produced).
- Runs `setup` / `services` / `boot` / `ready` from the registry as needed, then re-fetches holdout evidence from Worker and runs HOLDOUT.
- Failure → ESCALATED, **no** execution-retry spend (same spirit as publish path-gate lie detection). Does not start publish.
- Success → allows publish to be dispatched (or unblocked).
- **Call:** liveness / heartbeat coverage must include verify’s boot + holdout duration; builder extends the factory-wide timeout accordingly when implementing.

Empty holdout → verify still runs path-equivalent “bundle present” checks if any are defined later; for v1, empty holdout means verify may no-op HOLDOUT and succeed after confirming the bundle artifact is present. **Call:** builder may skip a full boot when holdout is empty, to save time.

#### A.5 Publish ladder

Unchanged in spirit from the parent:

- Re-runs the **path gate** on the bundle.
- Pushes the branch and opens the PR.
- **Does not** boot the app, run `checks`, or run holdout.
- Path-gate failure → ESCALATED, no retry spend.

#### A.6 What CODE GEN sees

Unchanged except: no holdout attachment, no `Holdout when` section, no `holdout_checks` list in any injected project summary. It continues to see spec, architecture (with `Holdout when` stripped), gzip handoff, ≤3 lessons, and prior-failure context.

### B. Harness regression pack (this repository)

#### B.1 Layout

```text
eval/harness-pack/
  README.md                 # how to run; baseline policy
  baseline.json             # pinned scores / thresholds (reviewed)
  tasks/
    <task-id>/
      instruction.md        # what the agent under test must do
      task.toml             # timeouts, resources, split: train|holdout
      environment/          # fixture repo snapshot or patch base
      tests/                # verifier; not given to the agent during the trial
  bin/
    run-pack.mjs            # deterministic runner entry (node)
```

**Call:** pack format follows Harbor task directories closely enough that a task can later be exported; DCF does not depend on Harbor as a runtime in this slice if a thin Node runner is enough.

#### B.2 What a pack run measures

For each task:

1. Run the **current** factory harness entry under test (the slice of Worker/workflow/agent invocation that the pack declares — builder picks the narrowest runnable harness stub that still exercises prompt + tool loop + verify).
2. Apply hidden `tests/` verifier.
3. Record: resolved (bool), regression (verifier P2P-style failures if the fixture defines them), tokens/tool calls if the harness reports them, duration.

Aggregate:

- **resolve_rate** on the evaluated split
- **zero_regression_rate** (tasks with no verifier regression)
- optional efficiency ceilings vs `baseline.json`

#### B.3 When it runs

GitHub Actions on this repository (not ShopUp claim):

- On PRs that touch a **harness pathset** (explicit list in `eval/harness-pack/README.md`). **Call:** at minimum `src/`, `.github/workflows/` that implement the factory build, and `eval/harness-pack/` itself.
- Required check name: `harness-pack` (exact). Branch protection on `main` must require it before merge once the workflow exists.
- Local: `npm run harness-pack` (or `node eval/harness-pack/bin/run-pack.mjs`) for the same entry.

#### B.4 Baseline and fail closed

- `baseline.json` stores the last accepted metrics for `train` and `holdout` splits separately.
- A PR fails if **holdout** `resolve_rate` drops by more than **Δ_resolve** below baseline, or **holdout** `zero_regression_rate` drops by more than **Δ_regr**, or efficiency exceeds **Δ_cost** when baseline defines it.
- **Call:** defaults Δ_resolve = 0.05 (5 percentage points), Δ_regr = 0.05, Δ_cost unset (no efficiency gate until baseline has cost numbers). Changing deltas is a reviewed edit to `baseline.json` / README, not a model decision.
- Updating baseline is a deliberate commit after a measured improvement on **holdout**, never after train-only gains.

#### B.5 Pack size for v1

**Call:** v1 ships with **≥10** tasks, of which **≥4** are `split = holdout`. Prefer fixture “widget” repos already used in registry tests over live customer code. Tasks must include at least one case where a plausible wrong patch fails the hidden verifier (Legacy-Bench lesson).

### C. Self-tune holdout

#### C.1 What counts as self-tune

Any change under the harness pathset that alters:

- system / developer prompts used by CODE GEN, CODE REVIEW, or pack agents
- lesson selection, embedding, injection, or fingerprint drop logic
- skills or always-on agent instruction files that steer coding behavior in the factory harness

**Call:** pure refactors with no prompt/lesson behavior change may skip the self-tune rule if the PR description cites `harness-pack: train-only-ok` **and** the pack CI still runs the full pack (holdout included). There is no skip of holdout scoring — only a documentation norm that reviewers don’t demand train-subset debugging. The holdout gate always applies when the pathset is touched.

#### C.2 Gate

- Ship criterion = **holdout** split vs baseline (section B.4).
- Authors may iterate using **train** split metrics locally.
- Promoting a production failure into a new pack task: add it as `split = holdout` by default. If used to author a lesson in the same change, the lesson’s retrieval tests must not be the only coverage — the new holdout task remains the regression oracle (GEPA / research #11).

#### C.3 Interaction with DCF lessons

Existing lesson fingerprints stay. This slice adds: repeated Escalate fingerprints **may** be proposed as new pack tasks via a this-repo GitHub Issue (`ready-for-human` or `ready-for-agent` to add the fixture). No automatic write into `eval/harness-pack/` from the Worker in this slice (**N5**).

## Machine / human surfaces

| Surface | Role in this slice |
| --- | --- |
| ShopUp + Worker claim/build | Build HOLDOUT (retry) + verify HOLDOUT (authority) + publish path gate |
| Target repo | Unchanged; no factory holdout files committed |
| This repo `eval/harness-pack/` | Harness + self-tune regression corpus |
| This repo CI | `harness-pack` required check |
| GitHub Issues (trial) | Queue for pack expansion / baseline bumps |

## Orders of work for the plan (not this doc’s job to schedule in detail)

1. Registry + types: `holdout_checks`; claim matching for holdout attachment; strip `Holdout when` from architecture before CODE GEN bundle.
2. HOLDOUT stage in build (retry) + **verify** job contract + publish unchanged for holdout; amend parent workflow docs for three jobs.
3. `eval/harness-pack/` skeleton, runner, ≥10 tasks, `baseline.json`, npm script.
4. GitHub Actions workflow for harness-pack + branch-protection note in README.
5. Docs: `docs/agents/` or research cross-link — how to write `Holdout when` and how to bump baseline.

## What’s left to the builder

- Exact Worker storage object keys and OIDC download API for holdout blobs.
- Whether build-job HOLDOUT reuses the already-booted DYNAMIC ENV URL or reboots (prefer reuse if the job still has the URL; document if not). Verify always boots its own environment (separate job).
- Bundle handoff from build → verify → publish (Actions artifact vs commit SHA); prefer a single immutable artifact id both verify and publish consume.
- Thin harness stub for pack tasks vs invoking a full Actions workflow (prefer in-process or local stub for CI time).
- Exact harness pathset globs.
- Initial widget fixture contents and the ≥10 task texts.
- Whether `Holdout when` parsing is a tiny shared markdown helper or inline in claim.

## Testable acceptance for this design (when implemented)

- Claim with duplicate holdout attachments escalates; zero holdouts → HOLDOUT no-op.
- CODE GEN prompt fixture tests assert absence of holdout body and `Holdout when` text.
- Build HOLDOUT failure increments execution retry and does not start verify or publish.
- Verify HOLDOUT failure escalates with no retry and does not start publish.
- Publish job fixture/contract tests assert it does not invoke holdout or boot commands.
- Pack runner fails CI when holdout resolve_rate is forced below baseline − Δ in a unit test with a fake baseline.
- Train-only improvement with holdout drop fails the gate in that same test harness.

## Size

**Project** — full design (this document). Implementation plan comes after approval via `writing-plans`.

## Calls made (builder / author)

- Attachment wins over `Holdout when` when both exist.
- Δ_resolve / Δ_regr default 0.05; Δ_cost off until baseline has cost numbers.
- v1 pack ≥10 tasks, ≥4 holdout; widget fixtures, not live customer repos.
- CODE REVIEW / CODE GEN retries see holdout failure **names + errors**, not holdout source.
- Empty holdout: verify may skip full boot in v1 after bundle-present check.

## Document history

- 2026-12-15: draft from research leverage band; partner asked to spec highest next leverage on a worktree.
- 2026-12-15: locked authoritative holdout as separate read-only **verify** job (partner chose option 2); G2 / A.4 / constraints / acceptance tests updated. Parent three-job amendment noted.
- 2026-12-15: partner approved design (“ok”); implementation plan written.
