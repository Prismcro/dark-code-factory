# Issue-driven demo harness (ready → build → PR)

Date: 2026-12-15

Status: **superseded 2026-12-19** — harness removed; [2026-12-19-shopup-only-factory-design.md](2026-12-19-shopup-only-factory-design.md).

Parent control plane: [2026-10-25-dcf-control-plane-design.md](2026-10-25-dcf-control-plane-design.md) (approved). Narrow trial (agent queue): [2026-12-15-github-issues-narrow-trial-design.md](2026-12-15-github-issues-narrow-trial-design.md). Claim loop (product path): [2026-11-16-claim-loop-design.md](2026-11-16-claim-loop-design.md). If this file and the parent disagree on **product** ShopUp intake, the parent wins. This harness is a **side demonstrator**, not a replacement for G1/N2/N5.

## Intent

Demonstrate an end-to-end, mostly unattended cycle:

1. A person opens a GitHub Issue on the **factory** repository (`Prismcro/dark-code-factory`).
2. Spec and plan are fleshed out on that Issue (person, optionally with agent assist).
3. The person sets the triage label to `ready-for-agent` (the signature).
4. From that label change, the harness runs build → tests → open PR on a **throwaway non-factory** target repository.
5. Traceability is recorded (Issue comments, Actions run URL, stable run id, Issue↔PR links).
6. A **clean-context review** runs on the PR. On **REQUEST_CHANGES**, a **rework** pass runs (writer fixes from the review text only, tests again, pushes, re-reviews). On **APPROVE** (or budget exhausted), the person receives the PR for human merge.

The LLM provider is **pluggable** (config / secret), not locked to one vendor product.

## Goals

- **G1.** Label `ready-for-agent` on a factory-repo Issue is the only automatic start signal for a demo run.
- **G2.** One green tracer: Issue → run → PR on the demo target → review (and rework if needed) → human can merge.
- **G3.** Durable traceability: every run has a `run_id`; the Issue always gets a comment with Actions URL, target repo, and PR URL when opened; the PR body cites the Issue; each review and rework round is commented on Issue and PR.
- **G4.** Writer and reviewer are separate contexts (reviewer does not see the writer transcript). Rework sees **only** the latest review body + current diff + Issue plan — never the original writer transcript.
- **G5.** Model calls go through a thin provider interface so Anthropic / OpenAI / other can be swapped by config without rewriting the workflow shape.
- **G6.** Review and rework are first-class: no PR is handed to the person as “done” without at least one formal review; REQUEST_CHANGES triggers automated rework until APPROVE or the rework budget is spent.

## Non-goals

- **N1.** Replacing ShopUp as product intake or changing control-plane **G1** / **N2** / **N5**.
- **N2.** Building into the factory repository itself (registry `factory_repo` refusal stays for the product path; this harness never treats `dark-code-factory` as the edit target).
- **N3.** Implementing the full F2 Worker claim loop or full F4 product workflow in this design (lessons may inform them later).
- **N4.** Fully automated planning from a one-line Issue (person still signs with the label).
- **N5.** Auto-merge of the demo PR.

## Anti-goals

- **AG1.** A run that edits `Prismcro/dark-code-factory` application code as the target.
- **AG2.** A reviewer that shares the writer’s transcript or “rubber-stamps” without reading the diff + Done when.
- **AG3.** Hard-coding a single vendor’s coding agent as the only way to run the loop (provider must be swappable).
- **AG4.** Starting a run on any label other than the transition to / presence of `ready-for-agent` for that Issue (no silent starts on `needs-triage`).
- **AG5.** Handing the person a PR with no formal review, or ignoring REQUEST_CHANGES without a rework attempt when budget remains.

## Constraints

- **Intake Issue** lives on `Prismcro/dark-code-factory`.
- **Edit target** is a dedicated throwaway repo under the same GitHub owner (default name: `dcf-demo-target`). Create it if missing; install the factory GitHub App (or a PAT scoped to that repo) for push/PR.
- **Planning (B.2):** Optional agent assist while labels are `needs-triage` / `needs-info`. The person must apply `ready-for-agent` before the harness starts. The Issue body (or attached `*spec*` / `*plan*` markdown artifacts when present) is the plan the writer reads.
- **Start event:** `issues` labeled / unlabeled filtered so a run starts when `ready-for-agent` is added (and the Issue is open). Re-label after a failed run may restart; single-flight per Issue is required (no two active demo runs for the same Issue).
- **Orchestration (chosen):** GitHub Actions on the factory repo as the first harness. Cloudflare Worker claim is out of scope for v1.
- **Secrets:** Model API key(s) and any target push credential live as repository (or environment) secrets on the factory repo — never in the Issue body. Document new names in `docs/environment-variables.md` when added.
- **Path gate:** Writer may only change paths allowed by the Issue’s `Allowed paths` (or a default allowlist for the demo target if the Issue omits them). Publish/review rejects out-of-scope paths.
- **Tests:** Writer must leave the demo target’s existing test command green (default: whatever `package.json` / CI in that repo defines; if empty, a minimal `npm test` or script the harness seeds).

## Approaches

1. **Actions-only side harness** (chosen for v1) — label → workflow → writer → test → PR → **review → (rework → review)\*** → Issue/PR comments. Fastest demonstrable cycle; provider via secret.
2. **Worker + Actions with Issues intake** — closer to product; deferred until after the tracer proves the loop.
3. **Vendor coding agent only** (Copilot / Claude Code / Cursor Cloud as the writer) — deferred as the sole path because it fights G5; a vendor may be one *provider backend* later, not the architecture.

**Partner decisions (2026-12-15):** A.2 throwaway non-factory target; B.2 optional planning assist, human flips `ready-for-agent`; hybrid: this harness now, ShopUp/F2 remains product critical path.

## Shape of a run

```text
Issue (factory repo)
  → [optional] planning assist (no auto-build)
  → label ready-for-agent
  → workflow: allocate run_id, comment "started" on Issue
  → writer: read Issue + plan, edit dcf-demo-target branch, run tests
  → open PR (head = dcf/<issue_number>/<run_id>), comment PR URL on Issue
  → loop (review_round = 1..max):
       reviewer (fresh context): Issue plan + diff + test output
            → formal PR review APPROVE | REQUEST_CHANGES
            → comment on Issue
       if APPROVE → break (hand to human)
       if REQUEST_CHANGES and rework_budget remains:
            rework writer: review body + current diff + Issue plan only (no prior writer transcript)
            → apply diffs, path gate, tests, push same branch
            → comment "rework N" on Issue + PR
            → continue loop
       else → break (hand to human with outstanding REQUEST_CHANGES)
  → stop for human merge
```

### Review

- **Input:** Issue body (plan / Done when), unified diff of the PR head vs base, latest test output. **No** writer `complete()` transcript.
- **Output:** Formal GitHub PR review (`APPROVE` or `REQUEST_CHANGES`) with a written rationale, plus a matching Issue comment.
- **Required:** At least one review completes before the workflow ends successfully for human handoff.

### Rework

- **Trigger:** Latest review event is `REQUEST_CHANGES` and rework rounds used &lt; budget.
- **Input to writer:** Review body text + current diff + Issue plan only (G4).
- **Actions:** Same as initial writer (unified diffs, path gate, tests) on the **same** branch; push new commits; do not open a second PR.
- **Budget (v1):** **2** rework rounds after the first review (at most **3** review passes total). Exhausted budget → leave the last `REQUEST_CHANGES` on the PR, comment on the Issue that the person should take over, and stop.
- **Traceability:** Each rework round comments on Issue and PR with round index, `run_id`, and Actions URL.

### Issue plan contract (minimum for ready-for-agent)

The Issue body (or linked artifacts) must make these recoverable, or the harness escalates with a comment and does not open a PR:

- **Done when** — observable check (command or short criterion).
- **Allowed paths** — globs under the demo target (default if omitted: `src/**`, `test/**`, `README.md` only — builder pins exact defaults in code).
- **In plain words** — Problem / Solution / Done when (same spirit as ShopUp tickets).

### Traceability

| Record | Where |
| --- | --- |
| `run_id` | Generated at start; in branch name, PR body, Issue comments |
| Actions URL | Comment on Issue at start and at terminal |
| PR URL | Comment on Issue when opened; PR body links `Fixes #N` or `Refs #N` on the **factory** Issue (cross-repo: explicit URL + `dcf-issue: N` footer) |
| Review outcome | Formal PR review + Issue comment (each round) |
| Rework round | Issue + PR comments with round index; new commits on same branch |

### Provider interface (builder detail)

A small module (or script) used by Actions:

- `complete({ system, messages, model }) -> { text, usage }`
- Provider selected by `DCF_DEMO_PROVIDER` (`anthropic` | `openai` | …) and matching API key secret.
- Per-role models: `DCF_DEMO_WRITER_MODEL` (writer + rework) and `DCF_DEMO_REVIEWER_MODEL`, falling back to `DCF_DEMO_MODEL` then provider defaults (Anthropic: Haiku writer / Sonnet reviewer).
- Writer and reviewer may use different model ids; both go through the same interface.

## Success criteria

- One Issue labeled `ready-for-agent` produces exactly one active run, then a PR on `dcf-demo-target` (or fails with a clear Issue comment).
- Every successful handoff has at least one formal PR review; REQUEST_CHANGES either produces a rework+re-review or an explicit budget-exhausted handoff.
- Reviewer posts without writer transcript; rework does not receive the original writer transcript.
- Person can merge the PR manually after APPROVE (or after taking over on exhausted rework).
- Swapping provider env does not require workflow graph changes (only secrets / model ids).

## Builder calls (settled for v1)

These were open after design review; wrong guesses would change the plan, so they are fixed here:

1. **Writer mechanics:** Model returns one or more **unified diffs** via `complete()`; the harness validates and applies them to a worktree. No tool-calling agent loop in v1. Cap: **3** apply rounds per run; then fail with Issue comment.
2. **Spec/plan source:** **Issue body only** for v1 (plain-words + Done when + Allowed paths). Optional GitHub Issue artifacts later; not required to start.
3. **Done when:** Demo target’s default test script **must** pass before PR open. Prose Done when is for the **reviewer**. If Done when contains a line `cmd: <allowlisted>`, the harness runs that command too (allowlist seeded in demo target / harness config).
4. **Target bootstrap:** **One-time operator setup** (create `dcf-demo-target`, install App or PAT). Workflow does not create org repos; missing target → Issue comment and fail.
5. **Re-run:** Always a **new** `run_id` and branch `dcf/<issue_number>/<run_id>`. If an open PR from a prior demo run for the same Issue exists, close it with a comment pointing at the new run before opening the new PR.
6. **Single-flight:** Actions `concurrency: demo-issue-<number>` cancels in-progress on new label; “active” ends when the **workflow** finishes (success or failure), not at merge.
7. **Path-gate failure:** **Fail the run** (no in-run CODE GEN retry loop in v1).
8. **Reviewer output:** Formal GitHub PR review: `APPROVE` or `REQUEST_CHANGES`, plus an Issue comment summarizing.
9. **Trigger:** `issues.labeled` when `ready-for-agent` is added. Also `issues.opened` if the Issue is opened already carrying that label.
10. **Review + rework loop:** After the first PR open, run review; on `REQUEST_CHANGES`, rework (same branch) then review again, up to **2** rework rounds; then hand to the person. Same path gate and test rules as the initial writer.

## What this leaves to the builder

- Exact workflow file names, job split, and OIDC vs PAT for pushing to the demo target.
- Whether planning assist is a separate workflow or out-of-band (Cursor/human); v1 may ship **without** automated planning assist as long as B.2 remains allowed.
- Seed contents of `dcf-demo-target` (minimal app + one test).
- Exact default Allowed paths and default test command strings.
- Allowlist entries for `cmd:` Done when lines.

## Open for later (not v1)

- Feeding this loop into Worker F2/F4.
- Auto-merge switch.
- Holding the factory repo as a build target.
- Multi-turn tool-using writer; ShopUp-style attachment fetch.
