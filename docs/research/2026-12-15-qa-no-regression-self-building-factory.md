# QA / No-Regression for a Self-Building Code Factory (2026-12-15)

## Scope

Research question: **how do real systems keep quality from regressing when agents (or the factory harness itself) produce or modify code**—including when the system can change its own prompts, tools, or agent code?

**Rules for this doc:** every approach below is grounded in a named public source (paper, product blog, open repo, or this factory’s own design). Approaches are **not invented**. Gaps and limits of each source are called out.

**Related in-repo context**

- Factory control plane already designs path gate → boot → `Done when` TEST → clean-context CODE REVIEW → publish re-check (`docs/superpowers/specs/2026-10-25-dcf-control-plane-design.md`).
- Setup research already ranks single-writer + clean reviewer + CI (`docs/research/2026-12-15-dark-code-factory-setup.md`).
- This document focuses on **QA / regression assurance patterns**, not agent topology alone.

---

## How to read the table

| Column | Meaning |
| --- | --- |
| **Layer** | What is under test: *product code*, *agent trajectory*, *harness/scaffold*, *self-modifying agent* |
| **Effort** | Rough build+ops cost for a factory like DCF (L/M/H) |
| **Regression signal** | What “no regression” means in that approach |

---

## Approaches (sourced only)

### 1. Fail-to-Pass + Pass-to-Pass execution oracle

**What it is:** Grade a patch by running tests that must flip fail→pass (resolution) and tests that must stay pass→pass (maintenance). Task solved only if **all** F2P and P2P pass.

**Sources:** Jimenez et al., [SWE-bench](https://arxiv.org/abs/2310.06770) / [ICLR 2024 PDF](https://proceedings.iclr.cc/paper_files/paper/2024/file/edac78c3e300629acfe6cbe9ca88fb84-Paper-Conference.pdf); OpenAI, [SWE-bench Verified](https://openai.com/index/introducing-swe-bench-verified/); grading logic in [swebench/harness/grading.py](https://github.com/SWE-bench/SWE-bench/blob/main/swebench/harness/grading.py).

**Pros**

- Industry-standard, reproducible oracle for “fixed vs broke existing.”
- Separates *progress* from *safety* (F2P vs P2P).
- Directly maps to factory `Done when` + full suite / nearby suite.

**Cons**

- Incomplete suites miss real regressions: [SWE-bench#280](https://github.com/SWE-bench/SWE-bench/issues/280) documents “successful” patches that fail unexecuted developer tests.
- Quality ceiling = quality of the test corpus; tautological agent-written tests pass F2P trivially if the agent also wrote them.

**Effort:** **L–M** if the target repo already has CI; **H** to curate gold F2P/P2P sets per ticket class.

**Fit for DCF:** Already partially present as TEST stage. Strengthen by requiring **pre-existing failing reproduction** for bug tickets and an explicit **P2P / adjacent suite** before PR Ready.

---

### 2. Hidden / held-out verifier tests (agent cannot see acceptance)

**What it is:** Agent gets instruction + environment; after submission, a separate verifier (`tests/`) runs. Acceptance evidence is **not** in the agent’s working context during the run.

**Sources:** Factory [Legacy-Bench](https://factory.com/news/legacy-bench) + [Factory-AI/legacy-bench](https://github.com/Factory-AI/legacy-bench); Harbor [verifier docs](https://docs.harborframework.com/tasks/verifier); Factory [evaluating coding agents on your codebase](https://factory.com/articles/evaluating-coding-agents-on-your-codebase); open pattern [learnwithparam/claude-verification-harness](https://github.com/learnwithparam/claude-verification-harness) (`holdout/` denied to the agent).

**Pros**

- Directly attacks self-biased tests (agent cannot tailor assertions to its implementation).
- Legacy-Bench reports agents declaring success while failing independent checks—exactly the factory failure mode.
- Factory guidance: define acceptance **before** the run; separate working tests from acceptance evidence.

**Cons**

- Holdouts leak if published datasets / shared volumes are readable ([Repo2RLEnv note](https://huggingface.github.io/Repo2RLEnv/concepts/tasks/): “private” ≠ secret once the dataset is downloaded).
- Maintaining dual suites (visible vs holdout) is ongoing product work.
- Silent-failure domains (e.g. COBOL in Legacy-Bench) still need dense oracles; agents get no signal.

**Effort:** **M** for a small holdout per project; **H** for a living Legacy-Bench-style corpus.

**Fit for DCF:** Highest-leverage add beyond green CI: store **reviewer-only checks** (or Worker-held secrets) that the build agent never mounts.

---

### 3. Clean-context independent code-review loop

**What it is:** Single writer produces a PR; a **separate** review agent sees diff (+ criteria), **not** the writer’s transcript; writer triages findings; loop until clear or budget exhausted.

**Sources:** Cognition, [Multi-Agents: What’s Actually Working](https://cognition.com/blog/multi-agents-working) (Apr 2026)—~**2 bugs/PR**, ~**58% severe**, best with **no shared prior context**; [Closing the Agent Loop](https://cognition.com/blog/closing-the-agent-loop-devin-autofixes-review-comments); ZenML case writeup of Cognition production; DCF CODE REVIEW stage already specifies fresh context.

**Pros**

- Production-measured bug catch rate on agent-written PRs.
- Avoids confirmation bias of “implementer reviews self” (aligned with Factory Missions rationale).
- Composes with CI: mechanical failures via CI; judgment via reviewer.

**Cons**

- Latency and token cost; Cognition notes multi-cycle loops can drag.
- Reviewer without hard criteria rubber-stamps (Anthropic / Factory warnings).
- Writer must filter false positives against original scope or the loop thrashs.

**Effort:** **M** (DCF already designs this); **L** incremental to wire autofix-on-review-comments.

**Fit for DCF:** Keep as mandatory before PR Ready / merge switch. Do not share CODE GEN transcript with CODE REVIEW.

---

### 4. Multi-gate QA stack: regression suite + adversarial review + security + black-box E2E

**What it is:** Before human (or auto-merge), require sequential gates: (1) CI/regression + co-evolving evals, (2) clean-context code review for intent, (3) security (e.g. STRIDE/OWASP-style agent passes), (4) product E2E agents that **boot the real surface** and exercise touched flows as a user.

**Sources:** Factory AI Council talk transcript summary in [Recursively Self-Improving Agents…](https://www.aicouncil.com/talks/recursively-self-improving-agents-as-autonomous-software-engineering) (explicit: agent must not be sole validator; co-evolving evals; adversarial review; security; E2E QA); Factory [How Missions Work](https://factory.com/news/missions-architecture) (validation contract before features; fresh black-box validators).

**Pros**

- Matches how a production “dark-ish” factory actually ships (Factory’s own description).
- E2E black-box catches user-visible regressions unit suites miss.
- Co-evolving evals from production failures close the loop as the product changes.

**Cons**

- Highest ops cost; E2E is “most time-consuming” in their own words.
- Security agent passes are heuristic unless paired with scanners / policy.
- Co-evolving evals can overfit recent failures if no holdout (see approach 11).

**Effort:** **H** end-to-end; **M** if you only add review + CI first.

**Fit for DCF:** Phased: path gate + TEST + clean review now; E2E when `run.checks` include Playwright/browser; security gate for risk-tiered tickets.

---

### 5. Deterministic harness gates (hooks, deny rules, Stop verification, path gates)

**What it is:** Quality rules that the **harness** always enforces—hooks, deny lists, Stop scripts, CI—not prompt advice the model may ignore.

**Sources:** Anthropic, [Claude Code best practices](https://code.claude.com/docs/en/best-practices) (deterministic vs non-deterministic table; Stop hook / tests / CI); [hooks guide](https://code.claude.com/docs/en/hooks-guide); DCF path gate + publish re-check + token caps + branch rulesets (`2026-10-25-dcf-control-plane-design.md`); verification-harness Stop + after-edit gates.

**Pros**

- Must-happen / never-happen without relying on model compliance.
- Path gates prevent out-of-scope damage even if tests are green.
- Cheap relative to extra model passes.

**Cons**

- Only enforces what you can encode as a script; won’t catch semantic product bugs alone.
- Over-strict hooks thrash agents; under-strict hooks become theater.
- Build job can still lie about test results unless publish/CI is authoritative (DCF residual risk note).

**Effort:** **L–M**.

**Fit for DCF:** Core of the factory. Treat CI + publish path gate as **enforcers of record**; agent-reported green is advisory.

---

### 6. Graph-based impact analysis → targeted P2P before commit (TDAD)

**What it is:** Build source↔test dependency map; before accepting a patch, tell the agent which tests are impacted so it can self-correct. Evaluated vs vanilla and vs “TDD prompt only.”

**Sources:** [TDAD: Test-Driven Agentic Development](https://arxiv.org/abs/2603.17973) (GraphRAG+TDD: P2P regression rate **6.08% → 1.82%** on SWE-bench Verified subset; bare TDD prompt **worsened** regressions to **9.94%**).

**Pros**

- Quantified regression reduction without sacrificing resolution much (−2 pp in their Phase 1).
- Shows that “tell the agent to do TDD” without target tests can **hurt**.
- Maps cleanly to Trail/call-graph tooling already used in this ecosystem.

**Cons**

- Results on open-weight models + 100/25 instances—not a factory production study.
- Map quality depends on language/tooling; polyglot monorepos harder.
- Still uses SWE-bench’s selected P2P set (same incompleteness as #1).

**Effort:** **M** if you already have a call graph; **H** to keep maps fresh in CI.

**Fit for DCF:** Strong candidate for “which tests to run” after CODE GEN—narrow expensive suites using impact, then require full suite on merge.

---

### 7. Continuous maintenance benchmarks (SWE-CI)

**What it is:** Evaluate agents not on one-shot patches but on **successive CI maintenance iterations**; metric includes **zero-regression rate** across the whole stream.

**Sources:** [SWE-CI](https://arxiv.org/html/2603.03823v4) — most models’ zero-regression rate **&lt;0.25**; only top Claude-opus class **&gt;0.5**; regression *rate* often rises with iteration while *magnitude* shrinks.

**Pros**

- Matches a factory’s real risk: quality compounds (or decays) across many tickets.
- Exposes that snapshot SWE-bench scores overstate long-horizon safety.

**Cons**

- Academic harness; expensive to run as a living gate.
- Doesn’t by itself prevent regressions—it **measures** them.

**Effort:** **H** as a continuous factory KPI; **M** as a periodic bake-off.

**Fit for DCF:** Use as **meta-eval** of writer models / harness versions over a fixed ticket stream—not as the per-PR gate.

---

### 8. Continuous evolution scoring with recall × precision (SWE-Milestone)

**What it is:** Stream milestones on one codebase; score each with **Recall** (F2P fixed) and **Precision** (improvements vs broken P2P), harmonic mean; also binary resolve rate.

**Sources:** [SWE-Milestone](https://arxiv.org/html/2603.13428v3).

**Pros**

- Explicitly refuses to treat “pass rate” as enough—progress vs safety are dual objectives.
- Continuous vs independent evaluation settings isolate error accumulation.

**Cons**

- Research benchmark construction cost.
- Needs curated milestone DAGs and gold patches.

**Effort:** **H**.

**Fit for DCF:** Conceptual template for dashboards: per ticket report F2P-like acceptance **and** P2P breakage count, never a single green boolean alone.

---

### 9. Harness / scaffold regression testing (fixed model, vary harness)

**What it is:** Hold the LLM fixed; evaluate sequential harness releases on a stratified task set for resolve rate, tokens, tool calls. Treat harness PRs as first-class quality risk.

**Sources:** [Don’t Blame the Large Language Model](https://arxiv.org/abs/2607.03691) (35 Qwen Code releases; **no** significant resolve-rate gain; later versions ~**2×** tokens/tool calls; call for **non-functional agentic regression testing**); [Scaffold Effect](https://kdd-eval-workshop.github.io/agenticai-evaluation-kdd2026/assets/papers/74_The_Scaffold_Effect_in_Codi.pdf) (up to **40×** tokens/solved by harness choice); [HarnessBench](https://github.com/Shikhaar/HarnessBench) (baseline tests before/after; regression safety; never trust harness self-report); OpenHands [benchmarks repo](https://github.com/OpenHands/benchmarks).

**Pros**

- Directly addresses **self-building factory** risk: changing the factory/harness can regress quality while people blame the model.
- Separates effectiveness from efficiency regressions.

**Cons**

- Needs pinned model + reproducible task pack + wire-level metering.
- HarnessBench is early/small community footprint—treat methodology, not maturity, as the takeaway.

**Effort:** **M–H** (start with a frozen 20–50 ticket pack run on every harness release).

**Fit for DCF:** **Mandatory** for factory-repo changes (Worker, workflow, prompts, tools): run the same customer-task pack before merging harness PRs.

---

### 10. Staged archive evaluation for self-improving agents (Darwin Gödel Machine)

**What it is:** Self-modifying coding agents enter an archive after staged screens (e.g. 10 → 50 → 200 SWE-bench tasks); keep editors that remain viable code-editors.

**Sources:** [Darwin Gödel Machine](https://arxiv.org/abs/2505.22954); critique/measurement in [Does Failure Feedback Direct Agent Self-Modification?](https://arxiv.org/abs/2610.14662) (typical edit repairs ~7 / breaks ~6 of 58; DGM archive does **not** hard-gate out benchmark regressions—viability ≠ net improvement); Commonplace ingest noting no strict acceptance gate beyond editability.

**Pros**

- One of the few **documented** self-building coding-agent loops with public logs and staged eval economics.
- Shows compute-aware screening beats always-full-bench.

**Cons**

- Selection on noisy subsets can promote regressing children.
- Independent analysis: no reliable target-specific repair from failure feedback in DGM logs; held-out gains are setting-dependent.
- Unsafe as a production factory without a hard net-change / holdout gate.

**Effort:** **H** (research-grade).

**Fit for DCF:** Steal **staged eval + viability check**; do **not** adopt “archive everything that still edits” without held-out net-change (see #11).

---

### 11. Train / validation / held-out splits for self-optimization (GEPA / DSPy)

**What it is:** When optimizing prompts or agent instructions, use disjoint train (update), val (select), **held-out test** (ship/no-ship). Never let test influence compile.

**Sources:** [DSPy GEPA docs](https://dspy.ai/current/getting-started/gepa-optimization/); [dspy#1181](https://github.com/stanfordnlp/dspy/issues/1181); practitioner regression example (train ↑, held-out ↓) in [simonw/research dspy-datasette-agent-prompts](https://raw.githubusercontent.com/simonw/research/main/dspy-datasette-agent-prompts/README.md); Methods protocol [DOI 10.1016/j.mex.2026.104041](https://doi.org/10.1016/j.mex.2026.104041).

**Pros**

- Classic ML discipline applied to prompt/agent self-tuning—prevents “optimizer ate the eval.”
- Documented real regressions when holdout is skipped or tiny.

**Cons**

- Needs labeled tasks and a stable metric.
- Small holdouts are noisy; one failure dominates.

**Effort:** **M**.

**Fit for DCF:** Any factory feature that **rewrites prompts, skills, or lessons retrieval** must ship behind a frozen held-out ticket pack.

---

### 12. Mutation-testing gates on AI-written PRs

**What it is:** Mutate changed production lines; fail the PR if mutation score on the diff falls below a threshold. Detects weak / confirmatory tests that coverage misses.

**Sources:** Controlled experiment [DEV: mutation gate blocked 15/15 assertion-stripped PRs; coverage blocked 0](https://dev.to/garyparker/a-mutation-gate-for-ai-written-prs-15-of-15-weak-prs-blocked-0-by-coverage-opf); practice guides [AI Testing in Practice](https://aitestinginpractice.com/articles/mutation-testing-ai-generated-code-ci-setup/), [Blueprint](https://docs.blueprint.macrodream.co/guides/testing-ai-written-code/), [SitePoint PR verification gates](https://www.sitepoint.com/ci-cd-verification-gates-ai-pull-requests/).

**Pros**

- Specifically targets the “AI wrote code **and** tests” collusion mode.
- Diff-scoped mutation keeps CI tractable.

**Cons**

- Slow; equivalent mutants create noise.
- Doesn’t prove the **spec** was right—only that assertions are sensitive.
- Threshold calibration needs a report-only period (Blueprint).

**Effort:** **M** for one critical package; **H** repo-wide.

**Fit for DCF:** Optional hard gate on auth/payments paths; report-only elsewhere.

---

### 13. Property / fuzz testing as a second oracle

**What it is:** State invariants the implementation must always satisfy; generate adversarial inputs. Often wired into Stop hooks so the agent cannot finish red.

**Sources:** Blueprint guide (fuzz + mutation as checks that don’t share author assumptions); practitioner [Claude Code Stop hook + Hypothesis](https://ranjankumar.in/claude-code-stop-hook-hypothesis-property-tests); Claude Code best practices (give a pass/fail check).

**Pros**

- Independent of example-based tests the agent invented.
- Cheap to run relative to E2E when properties are clear.

**Cons**

- Only works where properties are expressible; UI/product judgment stays hard.
- Flaky generators need seeding/discipline.

**Effort:** **M** per domain with clear invariants.

**Fit for DCF:** Strong for parsers, money/cents, pure transforms; weak as sole gate for UX tickets.

---

### 14. Best-of-N / worktree bake-off (+ optional judge)

**What it is:** Same task, isolated worktrees / models; compare candidates; pick one winner (human or automated judge). Do not merge parallel writers onto one tree.

**Sources:** Cursor [2.2 Multi-Agent Judging](https://forum.cursor.com/t/cursor-2-2-multi-agent-judging/145826) (official: judge checks logic + codebase; not optimized for size/style/cost); Cursor agent best practices / worktree patterns cited in setup research; practitioner caution that judge ≠ tests ([buildsoftwareusingai.com](https://www.buildsoftwareusingai.com/articles/worktree-isolation-and-best-of-n/)).

**Pros**

- Reduces single-model blind spots without shared-write conflicts.
- Isolation matches Cognition “writes stay single-threaded.”

**Cons**

- **N×** cost.
- LLM judge without shared acceptance tests can pick fluent-wrong.
- Not a regression detector by itself—needs the same oracle on each candidate.

**Effort:** **M** ops; **H** cost if always-on.

**Fit for DCF:** Hard tickets / risk tiers only; score each worktree with the **same** holdout + CI, then pick.

---

### 15. Process-quality scoring / Lucky Pass detection (AgentLens)

**What it is:** Beyond binary pass: inspect trajectories for regression cycles, blind retries, missing verification, disordered explore/implement/verify (“Lucky Pass”). Rank models by process quality, not only resolve rate.

**Sources:** Microsoft Research, [AgentLens](https://www.microsoft.com/en-us/research/publication/agentlens-revealing-the-lucky-pass-problem-in-swe-agent-evaluation/) (~10.7% of passing trajectories in their subset are Lucky Passes; rank shifts up to 5 places when scoring quality).

**Pros**

- Catches “passed by luck / flaky path” that green CI celebrates.
- Useful for choosing models/harnesses, not only patches.

**Cons**

- Research tooling; not a drop-in PR gate.
- Labeling / PTA construction cost.

**Effort:** **H**.

**Fit for DCF:** Offline audit of factory runs; flag Lucky Pass patterns in telemetry for escalate.

---

### 16. Contamination-aware / time-scrolling living evals (LiveCodeBench pattern)

**What it is:** Continuously add dated tasks; evaluate models only on problems **after** cutoff to avoid training contamination.

**Sources:** [LiveCodeBench](https://arxiv.org/abs/2403.07974) / [livecodebench.github.io](https://livecodebench.github.io/); GitHub release versions through `release_v6`.

**Pros**

- Prevents “we scored well because the model memorized the bench.”
- Template for factory: keep adding **new** internal tickets to the eval pack.

**Cons**

- Public LiveCodeBench refresh has slowed (community notes `release_v6` as terminal for post-cutoff windows on newest models)—the **pattern** still holds; the public dataset may not.
- Contest problems ≠ your product domain.

**Effort:** **M** to run; **H** to keep a living **internal** pack fresh.

**Fit for DCF:** Maintain a dated internal eval pack; never reuse the same 10 tickets forever when judging harness/model upgrades.

---

### 17. Co-evolving production evals + synthetic sessions from real failures

**What it is:** As agents work in production, mine failures into synthetic sessions / evals; A/B and side-by-side comparisons; keep humans on high-leverage review.

**Sources:** Factory AI Council talk (co-evolve evals; synthetic sessions over real failure cases; A/B); Factory [Agent Effectiveness](https://factory.com/articles/evaluating-coding-agents-on-your-codebase) methodology (rerun after product/model change; retain old set for continuity).

**Pros**

- Eval distribution tracks real factory work.
- Closes the loop between Escalate lane and future gates.

**Cons**

- Without holdouts (#11), co-evolution overfits yesterday’s bugs.
- Needs disciplined fingerprinting (DCF lessons already design failure signatures).

**Effort:** **M** ongoing.

**Fit for DCF:** Pair with lessons/fingerprints already in the control-plane design; promote repeated failures into **held-out** eval cases, not only into prompt hints.

---

## Cross-cutting failure modes (sourced)

| Failure | Evidence |
| --- | --- |
| Agent writes confirmatory tests | Factory Missions + AI Council talk; Legacy-Bench plausible-but-wrong |
| Green on selected tests, red on unrun suite | SWE-bench#280 |
| Prompt “do TDD” without impact map increases regressions | TDAD |
| Harness churn regresses quality/efficiency | Don’t Blame the LLM; Scaffold Effect |
| Snapshot pass rate hides long-horizon decay | SWE-CI; SWE-Milestone |
| Self-improvement edits break nearly as much as they fix | Failure Feedback / DGM analysis |
| Optimizer improves train, regresses holdout | GEPA practitioner report |
| Coverage 100% with useless assertions | Mutation gate experiment |

---

## Effort vs leverage map (for this factory)

| Priority band | Approaches | Why |
| --- | --- | --- |
| **Ship / keep first** | 1, 3, 5 (already in DCF design) | Cheap relative to value; already specified |
| **Highest next leverage** | 2 (holdout), 9 (harness pack), 11 (holdout for self-tune) | Attack self-bias + self-building factory risk |
| **Scale quality** | 4 (E2E + security), 6 (impact tests), 12–13 (mutation/properties) | Deeper oracles for agent-written tests |
| **Meta / research ops** | 7, 8, 10, 15, 16, 17 | Measure and improve the factory over time |

---

## What this factory already encodes (do not reinvent)

From `docs/superpowers/specs/2026-10-25-dcf-control-plane-design.md`:

1. Deterministic **path gate** (build + publish).
2. **TEST** against booted app via project `checks` / `Done when`.
3. **CODE REVIEW** without writer transcript.
4. Retry budgets, token caps, escalate, lessons with **failure fingerprints**.
5. Explicit residual risk: untrusted build job can **lie** about tests—publish/CI must be authoritative.

From setup research: single writer + clean reviewer + CI is the default flow; tests-as-oracle and bake-offs are documented patterns with external citations.

---

## Confidence & gaps

**High confidence**

- Independent acceptance evidence (holdout / F2P+P2P / E2E) beats agent self-report.
- Clean-context review is production-validated at Cognition.
- Harness changes need their own regression pack (Don’t Blame the LLM).
- Self-optimization without holdout regresses (GEPA practice + DGM analyses).

**Medium**

- Exact TDAD % reductions may not transfer to DCF’s languages/stack.
- Factory’s full four-gate stack is described in a talk/blog; public metrics per gate are thinner than Cognition’s review numbers.

**Gaps (no solid public source found in this pass)**

- End-to-end published eval of a **full ticket→merge dark factory** with cost + regression accounting (also noted in setup research).
- Vendor-closed harness internals for some commercial agents beyond blog-level description.

---

## Bottom line

For a **self-building** code factory, “no regression” is three different problems:

1. **Product code** doesn’t break — F2P/P2P, holdouts, E2E, mutation/properties (#1–2, #4, #12–13).
2. **Per-change process** isn’t self-congratulatory — clean review, validation contract before impl, authoritative CI (#3–5).
3. **Factory/harness/self-tune** doesn’t silently decay — harness regression packs, held-out splits, living dated evals (#9–11, #16–17).

No single approach replaces the others; every strong production narrative (Cognition, Factory, Claude Code) **stacks** deterministic gates + independent oracles + (optionally) clean review.

---

## Sources (primary)

1. Jimenez et al. — SWE-bench (arXiv:2310.06770; ICLR 2024)
2. OpenAI — SWE-bench Verified
3. SWE-bench issue #280 — incomplete test execution
4. Factory — Legacy-Bench; Missions architecture; evaluating agents on your codebase; AI Council talk
5. Harbor — verifier task format
6. Cognition — Multi-Agents: What’s Actually Working; Closing the Agent Loop
7. Anthropic — Claude Code best practices / hooks
8. TDAD — arXiv:2603.17973
9. SWE-CI — arXiv:2603.03823
10. SWE-Milestone — arXiv:2603.13428
11. Don’t Blame the LLM — arXiv:2607.03691
12. Scaffold Effect — KDD Eval Workshop 2026 PDF
13. HarnessBench / OpenHands benchmarks
14. Darwin Gödel Machine — arXiv:2505.22954; Failure Feedback — arXiv:2610.14662
15. DSPy GEPA docs; dspy#1181; simonw GEPA holdout regression writeup
16. Mutation gate experiment (DEV Community); Blueprint; AI Testing in Practice
17. Cursor 2.2 Multi-Agent Judging forum post (Colin)
18. AgentLens — Microsoft Research
19. LiveCodeBench — arXiv:2403.07974
20. DCF control-plane design + setup research (in-repo)

---

## Document status

Research only. No implementation commitment. Pick approaches from the priority band table when ready to design a QA slice for the factory.
