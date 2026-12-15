# Dark Code Factory Setup Research (2026-12-15)

## Executive summary

Your hypothesis is **largely correct for coding**:

1. **Multi-agent / parallel sub-agents are usually worse** on bounded software-engineering tasks than one strong single-threaded agent. Controlled studies (Kim et al. Nature MI 2026; Li et al. arXiv 2610.10263) show single-agent wins or ties on SWE-bench-style work, with sub-agents often **−18 to −24 points** and **1.4–3.3× tokens**.
2. **Broad skill packs rarely improve correctness.** SWE-Skills-Bench finds **39/49 skills → +0% pass rate** (mean **+1.2%**); an independent pack study found process change (more TDD) but **no clear correctness gain** and **1.5–2.8× tokens**. Prefer thin always-on repo rules + deterministic harness gates over skill stacks.
3. **What *does* work for a semi-dark factory** (Cognition, Factory, Cursor, HumanLayer, Anthropic):
   - One **writer** with continuous context
   - **Plan → implement → verify** with intentional context compaction
   - A **clean-context reviewer** (separate session; no shared coding trace)
   - Hard **railguards in the harness** (hooks, deny rules, tests, budgets) — not in prompts
   - Multi-agent only for **read-only fan-out**, **independent validation**, or **manager coordinating serial child writers** — never parallel writers on shared code

**Recommended factory default:** Flow #1 below (single writer + clean reviewer + CI). Escalate to Flow #3 only for multi-PR / multi-service scope.

---

## Evidence on multi-agent vs single-agent

| Source | Weight | Finding |
| --- | --- | --- |
| [Cognition — Don’t Build Multi-Agents](https://cognition.ai/blog/dont-build-multi-agents) (Walden Yan, Jun 2025) | Company / production | Default to single-threaded linear agent. Parallel writers lose shared context; actions carry conflicting implicit decisions. |
| [Cognition — Multi-Agents: What’s Actually Working](https://cognition.com/blog/multi-agents-working) (Apr 2026) | Company / production | Narrow exception: multi-agent OK when **writes stay single-threaded** and extra agents add intelligence (review, “smart friend”). Unstructured swarms still discouraged. |
| [Kim et al. — Capable LMs outgrow collaboration](https://www.nature.com/articles/s42256-026-01268-y) (Nature MI, 2026) | Peer-reviewed | On SWE-bench Verified, **all** MAS architectures degraded vs single agent (hybrid −1.3% … independent −12.8%). **Capability-saturation ~45%**: above that, more agents unlikely to help. |
| [Li et al. — When Sub-Agents Work in Parallel](https://arxiv.org/abs/2610.10263) (Oct 2026; summary [canberk.me](https://canberk.me/news/coding-agent-sub-agents-parallel-concurrency-study/)) | Large empirical (2,124 runs) | Claude Code SWE-bench Verified **83% → 59%** with sub-agents; Kimi **77% → 59%**; Codex flat 71%. Tokens **1.41–3.31×**. Failures: shared-state/merge 33%, governance 29%, orchestration 28%. Helps mainly on **long, decomposable** tasks. |
| [CooperBench](https://arxiv.org/html/2601.13295v1) | Academic | Two agents coordinating conflicting features: **~30% lower** success than one agent doing both (“curse of coordination”). |
| [Anthropic — Multi-agent research system](https://www.anthropic.com/research/multi-agent-research-system) (2025) | Lab | Multi-agent shines for **parallel research**; **most coding tasks** are poorly parallelizable; multi-agent ~**15×** chat token cost. |
| [Dbggr synthesis](https://dbggr.dev/articles/subagents-vs-single-agent/) (Oct 2026) | Secondary (cites studies) | Strong single agent is default; split for wide independent reading / clean-context review / very long builds. |

**Implication for a dark code factory:** treat “fleet of coding agents editing together” as anti-pattern. Parallelism belongs in **worktrees for alternative attempts** (Cursor) or **read-only research**, not concurrent writers.

---

## Evidence on skills / scaffolding vs bare model

| Source | Weight | Finding |
| --- | --- | --- |
| [SWE-Skills-Bench](https://arxiv.org/abs/2603.15401) (2026) | Academic | 49 public skills × ~565 tasks: **39 skills → zero pass-rate gain**; average **+1.2%**; some **−10%** from version-mismatched guidance; token overhead up to **+451%** with no gain. Only ~7 specialized skills showed meaningful gains (up to +30%). |
| [meabs skills-impact REPORT](https://github.com/meabs/experiments/blob/main/2026-10-skills-impact/REPORT.md) (2026-10) | Practitioner experiment | Superpowers / pstack / Pocock packs: **no demonstrated correctness gain** vs no-skills; Superpowers forced TDD process; cost **~2.3–2.8×** tokens (pstack), ~1.5–1.7× (Pocock). |
| [luismori synthesis](https://luismori.dev/article/skills-vs-default-agents-coding-benchmarks) | Practitioner | Default = no skills. Always-on facts → `CLAUDE.md` / `AGENTS.md` / rules. Skills only for **narrow, triggered, eval’d** procedures. |
| [Claude Code best practices](https://code.claude.com/docs/en/best-practices) | Vendor | Prefer **deterministic** harness (hooks, deny rules, tests, budgets) for must-happen / never-happen. Skills for team procedures the model can’t invent. Keep always-on files short. |
| [Cursor agent best practices](https://cursor.com/blog/agent-best-practices) | Vendor | Start simple; add rules only when the same mistake repeats. Skills load on demand. Plan first; TDD loop; review carefully. |

**Implication:** for a semi-dark factory, **thin repo constitution + hard gates** beats skill marketplaces. Skills are justified when you have a **repeatable procedure** (release, migration, PR open) and a **small eval** showing they help.

---

## Ranked flows (≥3)

Ranking criteria for *semi-dark* factory (ticket → PR with light human merge): **correctness on coding**, cost, operational complexity, fit to shared mutable codebases.

### Rank 1 — Single writer + clean-context reviewer + CI (Cognition / Factory pattern)

**Shape**

```text
Ticket / PRD → Planner (optional, same or new session)
    → Single Implementer (continuous context, feature branch)
        → tests / lint / typecheck loop until green
    → Fresh Reviewer agent (diff + acceptance criteria only; NO coding transcript)
    → Implementer fixes (filter review against original scope)
    → CI → human merge gate
```

**Pros**

- Matches Cognition production: Devin Review ~**2 bugs/PR**, ~**58% severe**, best when contexts are **not** shared.
- Avoids parallel-write failure mode (Li et al. 33% shared-state failures).
- Factory: agent must not be sole validator of its own work (self-biased tests).
- Anthropic: skeptical standalone evaluator easier than self-critical generator.

**Cons**

- Extra review pass = latency + tokens (usually worth it).
- Reviewer without criteria rubber-stamps (Anthropic warning; give spec + tests).
- Still needs strong primary model for the writer.

**Assessment:** **Best default** for your dark factory lanes (PRD → Architecture → In Progress → PR Ready). One writer owns the branch; review is a separate “intelligence” role, not a co-author.

**Score:** Correctness ★★★★★ · Cost ★★★☆☆ · Ops complexity ★★★☆☆ · Dark-factory fit ★★★★★

---

### Rank 2 — Spec / plan → implement with frequent intentional compaction (HumanLayer / Cursor)

**Shape**

```text
Research (read-only, maybe subagent) → durable Spec/Plan on disk
    → New Implementer session seeded ONLY from plan + acceptance tests
    → Keep context ~40–60% full; compact between phases
    → TDD: failing tests → implement → green → stop
    → Optional clean review → CI → human
```

**Pros**

- Cursor: planning before coding is the highest-leverage practice; revert+replan beats mid-stream repair.
- HumanLayer: research → plan → implement with compaction works on large brownfield (claimed 300k LOC Rust).
- Specs become the durable artifact (Sean Grove / HumanLayer); humans review specs + tests more than every line.
- Subagents OK for **research only** (Claude Code pattern Cognition endorsed in 2025).

**Cons**

- Requires discipline: bad plans poison the whole run.
- Compaction quality is hard; lossy summaries drop decisions (Cognition Principle 1).
- Less “hands-off” than Rank 1 until plans are high quality.

**Assessment:** **Best for brownfield / large repos** and for your Architecture lane. Pair with Rank 1’s clean reviewer at PR Ready.

**Score:** Correctness ★★★★☆ · Cost ★★★★☆ · Ops complexity ★★★★☆ · Dark-factory fit ★★★★☆

---

### Rank 3 — Manager + serial child writers (map-reduce-and-manage)

**Shape**

```text
Manager: decompose feature into PR-sized units with file ownership
    → Child A (PR1) completes + CI + merge (or rebase) before Child B starts
    OR children on disjoint paths / worktrees, never overlapping files
    → Manager synthesizes, opens umbrella PR / docs
    → Clean reviewer on each child PR
```

**Pros**

- Cognition 2026: live in Devin for week-scale / multi-PR work; “map-reduce-and-manage.”
- Escapes single context window without parallel conflicting writes.
- Matches dark-factory escalation path when one ticket is too big.

**Cons**

- High context-engineering tax (Cognition: managers over-prescribe; children assume shared state).
- CooperBench / Li: coordination failures if work isn’t truly partitionable.
- Cost and latency multiply; easy to over-fan-out.

**Assessment:** Use **only** when a single agent cannot finish within budget/context, and partitions are **file-disjoint** with a merge order. Not the default for In Progress tickets.

**Score:** Correctness ★★★☆☆ · Cost ★★☆☆☆ · Ops complexity ★★☆☆☆ · Dark-factory fit ★★★☆☆ (escalation only)

---

### Rank 4 (anti-pattern for coding) — Parallel coding swarm / dynamic concurrency by default

**Shape:** Orchestrator fans out many coding sub-agents that write concurrently.

**Pros:** Occasional wins on long decomposable greenfield (Li et al. LoopsBench); good demos with crisp verifiers (compiler tests).

**Cons:** Empirically worse on SWE-bench; 1.4–3.3× tokens; overwrite / merge conflicts; CooperBench coordination curse; Anthropic: coding poorly suited vs research.

**Assessment:** **Do not enable as factory default.** Selective concurrency only for complementary read-only work, alternative attempts in **isolated worktrees**, or independent validation.

**Score:** Correctness ★☆☆☆☆ · Cost ★☆☆☆☆ · Ops complexity ★☆☆☆☆ · Dark-factory fit ★☆☆☆☆

---

## Combination recipe (practical)

For your semi-dark factory board (Backlog → PRD → Architecture → In Progress → Escalate → PR Ready → Merged):

| Lane | Flow |
| --- | --- |
| PRD / Architecture | Rank 2 planner (human approve plan) |
| In Progress | Rank 1 single implementer; disable coding sub-agents |
| Escalate | Human or Rank 3 manager if scope exploded |
| PR Ready | Clean-context reviewer + CI; no shared writer transcript |
| Merged | Human (or strict CI + risk-tier policy) |

Optional cost knobs: Aider-style architect/editor split or Cognition “smart friend” (frontier primary + escalate) — see Cost section.

---

## Best prompts per agent role

Keep prompts short. Put stack/commands/never-dos in repo rules. Put must/never in **hooks**.

### 0. Ticket intake (router)

```text
You are the factory router. Do not write product code.

Input: ticket title, description, acceptance criteria, repo.
Output ONLY:
1) size: S | M | L | XL
2) flow: single-writer | plan-then-implement | manager-serial
3) risk: low | medium | high (secrets, migrations, public API, payments)
4) partition: list of file/path ownership if manager-serial, else "n/a"
5) stop conditions: commands that must pass before PR Ready

Rules:
- Prefer single-writer for S/M.
- Prefer plan-then-implement for brownfield M/L.
- Prefer manager-serial only if XL and partitions are file-disjoint.
- Never recommend parallel writers on the same files.
```

### 1. Planner / architect

```text
You are the planner. Research the codebase; do not implement.

Deliver a plan file with:
- Goal and non-goals
- Files to touch (paths)
- Step-by-step implementation order
- Acceptance tests to add/change (names + behavior)
- Risks and rollback
- Exact verification commands

Ask clarifying questions if acceptance criteria are ambiguous.
Stop when the plan is reviewable. Do not edit product code.
```

### 2. Implementer (single writer)

```text
You are the sole implementer on branch <name>. Follow the approved plan.

Constraints:
- Do not spawn coding sub-agents. Read-only search subagents OK if they return summaries only.
- Do not expand scope beyond the plan. If blocked, write Escalate notes and stop.
- Prefer existing patterns in-repo over inventing new abstractions.
- After substantive edits: run lint/typecheck/tests listed in the plan.
- Keep iterating until those commands pass OR you hit the budget/turn limit.
- Commit in small logical commits. Do not force-push. Do not touch secrets.

When done: summarize diff, tests run, and remaining risks. Open PR if gates pass.
```

### 3. TDD variant (optional first phase)

```text
TDD phase only:
1) Write failing tests for the acceptance criteria. No production implementation yet.
2) Run tests; confirm they fail for the right reason.
3) Stop and wait for approval of the tests.
```

Then a second implementer session: “Implement until these tests pass. Do not weaken or delete tests.”

### 4. Clean-context reviewer

```text
You are an adversarial reviewer. You have NOT seen the implementation transcript.

You receive: PR diff, ticket acceptance criteria, test output, plan (if any).

Find:
1) correctness / logic bugs
2) missing edge cases vs acceptance criteria
3) security / auth / data leaks
4) scope creep vs plan
5) weak or tautological tests

For each finding: severity (blocker|major|minor), file:line, why, suggested fix.
Do not rewrite the feature. Do not approve without evidence.
If no blockers, say "LGTM with residual risks: …".
```

### 5. Fix-from-review (same writer, new or continued session)

```text
You are the implementer addressing review findings.

- Fix blocker and major items that are in scope.
- Reject out-of-scope or incorrect findings with a one-line reason citing the plan/user intent.
- Re-run verification commands.
- Do not start unrelated refactors.
```

### 6. Manager (Rank 3 only)

```text
You are the manager. Children write code; you do not edit product files unless integrating.

- Split into PR-sized tasks with EXCLUSIVE file ownership lists.
- Start the next child only after the previous child’s CI is green OR run only disjoint worktrees.
- Pass each child: goal, ownership list, shared interfaces, forbidden paths.
- Require children to report: files changed, commands run, open questions.
- Synthesize progress; escalate conflicts to humans. No parallel edits to the same path.
```

### 7. Cost / smart-friend consult (optional tool, not a co-writer)

```text
Primary agent may call SmartFriend with a fork of full context and a broad question:
"What should I do next? Flag missed risks."

SmartFriend:
- Answer with concrete next actions.
- If missing files, tell primary to read them and ask again — do not invent.
- Suggest beyond the question when the trajectory shows a trap.
- Do not apply patches yourself.
```

---

## Railguards

Split **deterministic (harness)** vs **advisory (prompts/rules)**.

### Deterministic (must)

1. **Branch protection** — no direct push to main; required CI; human approval for high-risk repos.
2. **Sandbox / deny rules** — block force-push, secret paths, prod deploys, destructive git, credential files (Claude Code / Cursor hooks).
3. **Budget caps** — `--max-turns`, `--max-budget-usd`, wall-clock timeout; escalate ticket on hit.
4. **Verification gate** — PR Ready only if lint + typecheck + tests (and migrate dry-run if relevant) exit 0.
5. **Single-writer lock** — one agent session owns a branch; parallel agents only in **isolated worktrees** with explicit apply/merge.
6. **Disable coding concurrency by default** — no swarm / ultracode / multi_agent for S/M tickets.
7. **Clean review session** — reviewer gets diff + AC + test log only; no writer chat history.
8. **Secrets** — never in prompts; env/secret manager only; scanners on PR.
9. **Audit trail** — log model, prompts version, tool calls, costs per ticket (Factory-style governance).
10. **Risk tiers** — high-risk (auth, payments, data deletion) always human + extra review loop.

### Advisory (should)

1. Thin `AGENTS.md` / rules: commands, architecture pointers, never-dos — not style novels.
2. Skills only for eval’d procedures (PR create, release); not “write better code” packs.
3. New conversation per phase (plan vs implement vs review) — Cursor guidance.
4. Context utilization target ~40–60% with intentional compaction (HumanLayer).
5. Prefer worktree **bake-offs** (same prompt, pick best) over collaborating writers (Cursor).

---

## Cost optimization strategies

| Strategy | Evidence | Factory use |
| --- | --- | --- |
| **Default single agent** | Li et al.: concurrency 1.4–3.3× tokens, often worse | Off by default |
| **Observation masking / simple context trim** | JetBrains Complexity Trap: ~**50–57%** cost cut, solve rate matched or better vs LLM summary | Prefer simple trim over fancy summarizers first |
| **Turn control** | More with Less (2025): fixed limit @ ~p75 → **24–68%** cost cut; dynamic extensions another **12–24%** | Cap turns; allow extension on failing tests only |
| **Trajectory reduction** | AgentDiet: input tokens **−40–60%**, cost **−21–36%** | Strip redundant tool outputs mid-run |
| **Model routing in harness** | Factory: routing belongs in harness; Cognition smart-friend | Cheap/fast for scaffold; frontier for hard debug; reviewer can be mid-tier with strict rubric |
| **Architect / editor split** | Aider pattern | Strong model plans; cheaper model applies diffs when quality holds |
| **No skill packs by default** | SWE-Skills-Bench / meabs | Avoid 1.5–2.8× token tax |
| **Prompt cache friendly prompts** | Factory harness notes | Stable system prefix; put large tool results in files |
| **Tests as cheap oracle** | Cursor TDD | Iterate against local tests before expensive review models |
| **Bake-off selectively** | Cursor parallel models | Only on hard tickets; pick one winner — don’t merge all |

**Rough routing policy**

```text
S ticket: mid model, single writer, no review model if CI strong
M ticket: frontier writer OR mid + smart-friend once; always clean review
L/XL: plan on frontier; implement mid/frontier; manager only if partitioned; review frontier
```

---

## Sources (primary / high weight)

1. Walden Yan, Cognition — [Don’t Build Multi-Agents](https://cognition.com/blog/dont-build-multi-agents) (2025-06-12)
2. Walden Yan, Cognition — [Multi-Agents: What’s Actually Working](https://cognition.com/blog/multi-agents-working) (2026-04-22)
3. Kim et al. — [Capable language models can outgrow the benefits of collaboration](https://www.nature.com/articles/s42256-026-01268-y) (Nature Machine Intelligence, 2026)
4. Li et al. — [When Sub-Agents Work in Parallel…](https://arxiv.org/abs/2610.10263) (2026-10); [canberk.me summary](https://canberk.me/news/coding-agent-sub-agents-parallel-concurrency-study/)
5. CooperBench — [Why Coding Agents Cannot be Your Teammates Yet](https://arxiv.org/html/2601.13295v1) (2026-01)
6. Anthropic — [How we built our multi-agent research system](https://www.anthropic.com/research/multi-agent-research-system) (2025-06)
7. SWE-Skills-Bench — [arXiv:2603.15401](https://arxiv.org/abs/2603.15401) (2026-03)
8. meabs — [2026-10-skills-impact/REPORT.md](https://github.com/meabs/experiments/blob/main/2026-10-skills-impact/REPORT.md)
9. Claude Code — [Best practices](https://code.claude.com/docs/en/best-practices)
10. Cursor — [Best practices for coding with agents](https://cursor.com/blog/agent-best-practices) (2026-01)
11. HumanLayer — [Advanced Context Engineering for Coding Agents](https://www.hlyr.dev/blog/advanced-context-engineering) (2025-08)
12. JetBrains Research — [The Complexity Trap](https://kairos.jetbrains.com/research/articles/the-complexity-trap) (observation masking)
13. ACM — [More with Less: Turn-Control Strategies](https://doi.org/10.1145/3744916.3773250); [Trajectory Reduction / AgentDiet](https://doi.org/10.1145/3797084)
14. Factory — [Droid / frontier harness](https://factory.com/news/frontier-harness); [model routing in harness](https://factory.com/news/model-routing-belongs-in-the-harness)
15. ZenML / Cognition production notes — [Code generation and review at scale](https://www.zenml.io/llmops-database/multi-agent-systems-in-production-code-generation-and-review-at-scale)
16. Secondary synthesis — [Dbggr: Subagents vs single agents](https://dbggr.dev/articles/subagents-vs-single-agent/) (2026-10); [luismori skills vs default](https://luismori.dev/article/skills-vs-default-agents-coding-benchmarks)

---

## Confidence & gaps

**High confidence**

- Single writer default for coding; parallel coding sub-agents hurt on SWE-bench-class tasks.
- Clean-context review is the best-supported “multi-agent” coding pattern.
- Broad skills are expensive and usually not worth it; thin rules + harness gates win.
- Context/turn control cuts cost ~25–50%+ without needing multi-agent.

**Medium / evolving**

- Exact capability-saturation threshold (~45%) is empirical to Kim et al.’s setups.
- Li et al.: one run per cell; agent versions dated Jul 2026 — treat as snapshot.
- Manager-serial quality depends on Cognition-scale engineering; easy to get wrong.
- Smart-friend with weak primary still shaky (Cognition’s own assessment).

**Gaps**

- Few public evals on *full* dark factories (ticket → merge) end-to-end with cost accounting.
- Your board’s human Escalate lane is underrepresented in papers — treat as necessary product policy, not model magic.
- X/Twitter practitioner chatter not included (search unavailable this session).

---

## Bottom line for your semi-dark factory

1. **Believe the rumor** for coding: multi-agents and skill packs are usually suboptimal vs a strong bare (or lightly ruled) single agent + tests.
2. **Build Flow #1** as default; **Flow #2** for hard/brownfield planning; **Flow #3** only when partitioned.
3. Invest in **harness railguards and verification**, not orchestrator theatrics.

---

## Deep dive: Superpowers + TDD — is the quality ROI worth it?

### What Superpowers’ TDD actually demands

From `obra/superpowers` `test-driven-development` skill (Iron Law):

- **No production code without a failing test first**
- If you wrote code first → **delete it** and start over
- Always for features, bug fixes, refactors; exceptions only for prototypes / generated / config
- Mandatory verify-red and verify-green (watch fail, then watch pass)

This is **process enforcement**, not a correctness oracle. The model still invents the test; a wrong test can green-lock a wrong implementation (Dan Luu’s finding).

### Evidence table (quality vs cost)

| Study | Setup | Correctness / quality | Process | Cost |
| --- | --- | --- | --- | --- |
| [meabs 2026-10-skills-impact](https://github.com/meabs/experiments/blob/main/2026-10-skills-impact/REPORT.md) | 162 runs; Superpowers vs none; Java shopizer; Codex + Cursor | **No pass-rate gain demonstrated**: 24/24 vs 22/24 (+8 pts, CI −7…+26). Ceiling on most cells | **Strong process effect**: test-file-first 31/36 vs 0/36; confirmed TDD 19/36 vs 0 | **~2.3–2.8× tokens** |
| Same study, test quality | Mutation of agent-written BUG tests | On **Codex**, control already caught both planted defects 6/6 — Superpowers tied. On **Cursor**, Superpowers made the agent write tests at all (control rarely did) | — | — |
| [Krupa 2026-09](https://bartlomiejkrupa.dev/articles/does-superpowers-beat-no-plugin/) | 192 runs; Superpowers v6.4.2 vs bare Claude Sonnet 5.5 | Fix correctness **same**. **One deliverable win**: regression test on bugfix **8/8 vs ~4/8**. Features: same code, only order differs | Habits fire reliably | **~1.33×** (1.08–1.63) |
| Same, brainstorming | Vague “build me X” | **Anti-dark-factory**: asks, writes **no code** 8/8 with plugin; working tool 8/8 without | Ask-first wins the skill’s own grader | Cheap but empty headless |
| [Gojayev Zenodo 2026-12](https://doi.org/10.5281/zenodo.24726979) | 480 SWE-bench Verified runs; one-line test-first vs fix-first in CLAUDE.md | Resolve **equivalent**: 91.7% vs 90.0% (+1.7 pts, CI 0…4.2) | 97–99% rule compliance | Test-first **~11% more $** than fix-first |
| [Hampson / Kun TDD bench](https://whamp.github.io/blog/2026-06-13-i-tried-to-disprove-the-tdd-benchmark-i-reproduced-it/) | SWE-style TDD skill vs control | TDD **−4.6 mean points** vs control; reproduction confirmed | — | TDD ~**$1.73–1.81** vs control **$1.12** (~+54%) |
| [Luu / Stackness](https://stackness.dev/blog/do-testing-instructions-improve-coding-agent-correctness-what-30-conditions-on-one-zstd-task-measure) | 30 conditions on Zstd decode | TDD **5–7 pts below** default; agents wrote more incorrect tests that enforced wrong behavior | TDD followed (67/160 had failing tests before impl) | Similar $ |
| [Böckeler / Fowler](https://martinfowler.com/articles/exploring-gen-ai/tdd-in-the-agent-loop.html) | Small greenfield; Opus judged quality | **No clear quality win**; non-TDD often ranked higher (full design before locking first test) | Agents sometimes fake red | TDD **2.96–8.5× tokens** |
| [meabs TSK](https://programmingtheloop.com/experiments/test-skill/) | 360 runs; “write focused API test” vs skill vs stop-hook | Relevant tests **≠** more correct changes (41–47/60 vs 40/60). **Medium effort, no tests: 49/60** (best) | One paragraph → 56/60 relevant tests; **skill added nothing** | Test arms ~2.4–3× cost/correct |

### Synthesis — quality ROI

**Strict Superpowers TDD as always-on factory policy is a weak quality investment.**

1. **Does not clearly raise hidden-test / resolve correctness** when the baseline model is already competent (meabs, Gojayev, Luu, Hampson, Fowler).
2. **Does raise process adherence** (test-first, red→green). That is real, measurable, and expensive.
3. **The quality win that *is* real** is narrower: **guaranteeing a regression test exists** on bugfixes when the bare agent would ship a correct fix with no test (Krupa). That is *future* protection, not same-ticket correctness.
4. **Failure modes unique to agent TDD**
   - Tests encode the agent’s wrong model of the system → green and still wrong (meabs half-fixes; Luu).
   - Minimal green from the first test **locks a local design**; non-TDD that designs first can score better on completeness (Fowler).
   - Superpowers **brainstorming** blocks headless/dark runs on vague tickets (asks forever).
5. **Cheaper substitutes that match the useful part of TDD**
   - One paragraph: “add a focused regression that fails without your change and passes with it” (TSK: 56/60, no skill pack).
   - **Stop hook / CI gate** requiring a relevant test (TSK: 58/60).
   - **Fix-first + then test** (Gojayev: same resolve, ~11% cheaper than test-first).
   - **More reasoning effort** beat every testing instruction for correctness in TSK.

### Recommendation for your semi-dark factory

| Policy | Verdict |
| --- | --- |
| Always-on full Superpowers pack | **No** — 1.3–2.8× cost; correctness unproven; brainstorming fights autonomy |
| Always-on Iron Law TDD | **No** for quality ROI; optional for teams that care more about process artifacts than $ |
| Bugfix tickets: require regression test (hook or one-line rule) | **Yes** — captures Krupa’s only real deliverable win |
| Feature tickets: plan + fix-first + verify E2E + CI | **Yes** — aligns with Flow #1/#2 |
| Weak models that skip tests (Cursor/Grok in meabs) | TDD/skills help **get tests written**; still not proven to beat “just tell it to test” |
| Strong models | Prefer **verify.sh / CI / stop hook** over Superpowers TDD |

**Quality-wise bottom line:** pay for TDD when you are buying **regression insurance and process consistency**, not when you are buying **higher first-pass correctness**. For a dark factory, prefer **deterministic test gates + clean review** over Superpowers’ Iron Law.

### Extra sources for this section

17. meabs — [2026-10-skills-impact REPORT](https://github.com/meabs/experiments/blob/main/2026-10-skills-impact/REPORT.md)
18. Bartłomiej Krupa — [Superpowers vs no plugin (192 runs)](https://bartlomiejkrupa.dev/articles/does-superpowers-beat-no-plugin/)
19. Orkhan Gojayev — [Does Test-First Pay Off… SWE-bench Verified](https://doi.org/10.5281/zenodo.24726979) (Zenodo, 2026-12)
20. Will Hampson — [TDD benchmark reproduction](https://whamp.github.io/blog/2026-06-13-i-tried-to-disprove-the-tdd-benchmark-i-reproduced-it/)
21. Birgitta Böckeler — [TDD inside the agent loop](https://martinfowler.com/articles/exploring-gen-ai/tdd-in-the-agent-loop.html) (martinfowler.com)
22. Stackness / Luu summary — [Do testing instructions improve correctness?](https://stackness.dev/blog/do-testing-instructions-improve-coding-agent-correctness-what-30-conditions-on-one-zstd-task-measure)
23. Programming the Loop — [experiment TSK](https://programmingtheloop.com/experiments/test-skill/)
24. obra/superpowers — [TDD skill](https://github.com/obra/superpowers)
