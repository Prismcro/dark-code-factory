# ShopUp-only Factory Rollback Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Retire GitHub Issues as a work queue and build input, preserve shared build tooling, and document what blocks the first ShopUp-triggered build.

**Architecture:** Delete Issue intake and orchestration. Feed the existing writer a structured synthetic task in Vertex smoke. Keep GitHub Actions and PR review, and describe the missing ShopUp runtime without implementing it.

**Tech Stack:** Node.js 22+, TypeScript, `node:test`, GitHub Actions, OpenTofu, Vertex AI, and the existing Docker-backed target sandbox.

**Spec:** [ShopUp-only factory rollback](../specs/2026-12-19-shopup-only-factory-design.md)

## Global Constraints

- ShopUp `dark-code-factory` board 103 owns agent pickup and backlog. The product build trigger contract is `Ready to Build` on registered boards; the factory repo remains ineligible as a build target.
- Preserve the ShopUp registry, claim rules, holdout and harness-pack checks, and independent Vertex deploy and smoke. Add no dependencies or provider/runner abstraction.
- No live build, infrastructure deployment, mirror migration, task creation, or changes to remote Issues, labels, secrets, deployed trust, default branches, environment protections, or demo repositories.
- The report lives at `reports/shopup-first-build-gap-analysis.md`, outside `docs/`. Link it from the README and retired operator guidance.

## Review Focus

1. **Manual prod bypass:** removing the label trigger must also remove `workflow_dispatch.inputs.issue_number`, Issue write permissions, and the Issue CLI entry point. Task 1 checks all four.
2. **False-positive writer smoke:** the patched `HELLO = 1` must reach the sandbox runner, and a failed sandbox check must fail the smoke. Task 1 tests both without live inference.
3. **Stale activation commands:** `activate` and `live` must fail before credential or `gh` access. Vertex smoke still requires both role models and invoke WIF but no provider activation variable. Task 2 tests both paths.
4. **Trust separation:** invoke still admits `vertex-smoke.yml`; deploy still admits `vertex-deploy.yml`. Neither admits the retired workflow paths, and repo/ref/environment constraints stay unchanged. Task 2 checks the rendered trust conditions.
5. **Pickup/build confusion:** board 103 is the agent queue, not proof of a registered build target. Task 3 checks active guidance and keeps the existing `factory_repo` refusal test.

---

### Task 1: Remove Issue execution and preserve the writer smoke

**Files:** Delete `.github/workflows/demo-ready-for-agent.yml`, `.github/workflows/demo-ready-for-agent-prod.yml`, `scripts/demo-harness.ts`, `src/demo/{parseIssue,liveIntent,runId}.ts`, and `test/demo/{parseIssue,liveHarness}.test.ts` after confirming callers. Modify `package.json`, `src/demo/{runWriter,writer}.ts`, `scripts/vertex-writer-smoke.ts`, and `test/demo/{runWriter,writer}.test.ts`. Add `test/shopupRollback.test.ts`.

**Interfaces:** Export `WriterTask = { description: string; doneWhen: string; allowedPaths: string[]; cmds: string[] }` in `src/demo/writer.ts`. Use `buildWriterMessages(task: WriterTask, treeListing: string)` and replace `issueBody` with `task: WriterTask` in `runWriterOnce`. Keep its other options and return type. Extract the existing synthetic fixture/run from the CLI into `runSyntheticWriterSmoke(model: string, runTests?: (worktree: string, cmds: string[]) => { ok: boolean; output: string }): Promise<RunWriterResult>`. Default `runTests` to the current sandbox behavior; running the script directly still performs the real Vertex probe before the fixture.

- [ ] **Baseline:** Run `trail status` (build if missing), `npm ci`, `npm test`, and `npm run harness-pack` in the isolated branch. Record pre-existing setup or test failures separately.
- [ ] **Write the failing checks.** Parse workflow YAML using the installed `yaml` dependency. Assert no `issues` trigger, `workflow_dispatch.inputs.issue_number`, `issues: write`, or `demo:harness` script. Assert CI still runs `npm test` and model validation, `harness-pack.yml` runs `npm run harness-pack`, and `vertex-smoke.yml` calls the writer smoke. Convert writer tests to structured input: prompt contains description and acceptance criteria; out-of-scope diffs fail before testing. Test the synthetic smoke with injected `runTests`: assert the checked-out fixture has `HELLO = 1` and `cmds` is `["npm test"]`; an always-failing runner must return `ok: false`.
- [ ] **Run red:** `node --experimental-strip-types --test test/shopupRollback.test.ts test/demo/{runWriter,writer,targetSandbox}.test.ts`. Expect Issue-workflow and structured-input checks to fail before the change.
- [ ] **Implement:** Confirm helper callers with Trail. Delete both workflows and the Issue CLI and dedicated helpers, including Issue lookup, comments, run markers, and special formal review wiring. Keep reusable provider, reviewer/rework, diff, command allowlist and sandbox code. In the retained smoke use `{ description: "Export HELLO from src/smoke.js", doneWhen: "npm test passes", allowedPaths: ["src/**"], cmds: ["npm test"] }`; keep the original `HELLO = 0`, fixed diff, Vertex probe, Docker execution, and nonzero exit on failure. Keep the synthetic temp directory scoped to the run and clean it up on success or failure.
- [ ] **Run green:** Repeat the focused command; assert all tests pass without Vertex credentials. Confirm the only non-test writer call is the synthetic smoke.
- [ ] **Commit** Task 1 as `Retire Issue build entry points and preserve writer smoke`.

### Task 2: Remove Issue-only Vertex configuration and trust

**Files:** Modify `src/vertex/{env,sync,mergeOutputs,inventory}.ts`, `config/vertex-environments.json`, `scripts/vertex-{preflight,sync}.ts`, `test/vertex{Preflight,Sync,MergeOutputs,Infra}.test.ts`, `infra/vertex/bootstrap/{main.tf,tests/bootstrap.tftest.hcl}`, `infra/vertex/deploy/{outputs.tf,tests/deploy.tftest.hcl}`, and `.env.example` if it advertises retired inputs. Remove `scripts/vertex-record-smoke-evidence.ts`, `src/vertex/{smokeEvidence,trustedRef,expectedOutputs}.ts`, and `test/vertexSmokeEvidence.test.ts` only after confirming retained code does not use them.

**Interfaces:** `checkVertexEnv(stage, environment, env)` supports `deploy | smoke`. `syncPhase(phase, environment, outputs, writer, reader)` retains `seed | bootstrap | runtime`; `partitionGithubOutputs` retains `{ bootstrap, runtime }`. Keep the `github_environment_variables` output contract without the Issue-only `DCF_DEMO_PROVIDER` activation key.

- [ ] **Write the failing checks.** Assert smoke passes without `DCF_DEMO_PROVIDER` and fails separately without each role model or the invoke WIF provider. Assert seed preserves existing nonempty values, and bootstrap/runtime update only their owned keys, including both runtime role models. Assert `vertex-sync.ts activate dev` and `vertex-preflight.ts --stage live --environment dev` exit 2 with usage and no credential or `gh` access. Assert deploy output omits the provider key, retains both models, and invoke/deploy trust conditions include only their respective smoke/deploy workflow prefixes while retaining repository, environment, and ref constraints.
- [ ] **Run red:** Run the focused Node suite and both mocked Tofu suites from the green step. Expect stale selector or trust checks to fail.
- [ ] **Implement:** Remove the `live` stage and `activate` phase with explicit CLI allowlists, and remove activation-only artifacts/readback after proving they have no callers. Keep both WIF providers/service accounts, the state bucket, retained binding checks, and both `DCF_DEMO_*_MODEL` outputs. Keep reusable provider selection and credential fallbacks where consumed independent of the Issue workflows; do not activate them via GitHub environment sync. Narrow invoke trust to `vertex-smoke.yml@`; retain `vertex-deploy.yml@` deploy trust and the existing ref, identity and environment conditions. Remove retired settings from `.env.example` and keep the living operator inventory in Task 3 aligned in the same branch.
- [ ] **Run green:** Expect the following to pass locally without live credentials:

  ```sh
  node --experimental-strip-types --test test/vertex{Preflight,Sync,MergeOutputs,Infra}.test.ts test/shopupRollback.test.ts
  node --experimental-strip-types scripts/vertex-validate-models.ts
  tofu fmt -check -recursive infra/vertex
  tofu -chdir=infra/vertex/bootstrap init -backend=false
  tofu -chdir=infra/vertex/bootstrap test
  tofu -chdir=infra/vertex/deploy init -backend=false
  tofu -chdir=infra/vertex/deploy test
  ```

- [ ] **Commit** Task 2 as `Remove Issue-only Vertex configuration and trust`. These checks verify repository definitions, not deployed trust or live inference.

### Task 3: Restore ShopUp guidance and publish the first-build gap report

**Files:** Modify `AGENTS.md`, `README.md`, `GLOSSARY.md`, `docs/ARCHITECTURE.md`, `docs/agents/{issue-tracker,triage-labels,holdout-and-harness-pack}.md`, `docs/{environment-variables,demo-target,vertex-ai-bootstrap}.md`, and `test/shopupRollback.test.ts` where they refer to the trial. Add `reports/shopup-first-build-gap-analysis.md`. Mark the December 15 narrow-trial and Issue-demo specs, Issue-demo plan, and demo per-role model plan superseded where applicable. Add partial supersession to the Vertex and role-provider designs/plans where they prescribe live Issue execution; preserve independent design history.

**Interfaces to cite, not change:** `acceptProject`, `checkClaimPin`, `decideClaim`, `matchTicketFiles` (whose result calls the plan role `architecture`), and the retained writer/sandbox and holdout checks.

- [ ] **Write the failing checks.** Extend the rollback test to assert active agent/tracker guidance references ShopUp board `103`, triage documents `Triage: ready-for-agent` separately from `Ready to Build`, active pickup instructions do not use `gh issue`, and the README and retired demo runbook link to the exact report location. Keep existing registry refusal, claim, and attachment tests unchanged.
- [ ] **Run red:** `node --experimental-strip-types --test test/shopupRollback.test.ts test/registry.test.ts`; expect missing links or old guidance to fail while registry tests pass.
- [ ] **Update guidance:** Restore ShopUp pickup instructions and all five description-based triage roles, remove live mirror instructions, and turn the demo target runbook into a retirement notice. Mark architecture diagrams as intended wiring wherever needed. Inventory retired inputs in `docs/environment-variables.md`, preserving origins for remaining `.env`, `TF_VAR_*`, Worker, and Vertex settings; distinguish retained library inputs from Actions wiring. Document the independent Vertex workflow sequence as seed → bootstrap → deploy → runtime sync → smoke. Audit every remaining Issue-trial reference for active guidance vs. explicit history.
- [ ] **Write the report from the post-rollback tree.** For each stage give source evidence, tested behavior, missing or live-unverified runtime, smallest next step, and pass condition:
  1. **Register one non-factory target:** `src/registry/project.ts`, registry tests, `infra/app-manifest.json`, and `infra/scripts/github-app.ts`. Verify one accepted board/repo pair and actual installation access. Full registry sync is not required.
  2. **Poll and claim:** `infra/worker.js` (404 shell), `infra/worker.tf`, `src/registry/claim.ts`, and the claim-loop design. Verify concurrent pickup yields one active claim, expired or unadvanceable claims recover, and unrelated tasks do not dispatch.
  3. **Fetch and validate intake:** `src/registry/plan.ts` and registry tests. Existing matching selects filenames, not bytes. Fetch, validate, and persist the spec and plan; verify missing, ambiguous or unreadable attachments escalate without dispatch. Optional holdout/gzip is not a prerequisite.
  4. **Dispatch and bind:** remaining workflows and the control-plane run credential contract. Verify one authenticated run binds to the task, wrong run identity is rejected, and an accepted dispatch with a lost response reconciles before retry.
  5. **Build, verify and publish:** retained writer, sandbox and holdout checks. Verify a tested diff, one PR awaiting human review, and a ShopUp backlink. Do not require merge or post-merge lessons.

  Describe operator recovery evidence: task ID and status note, claim/run row and timestamps, attachment references, Actions URL/logs, terminal reason, and PR URL. Separate remote cleanup candidates—trial mirrors, labels, demo repo/review automation, retired secrets/settings, default branch/rulesets, and deployed WIF—from local changes. Do not claim a live build or perform the cleanup.
- [ ] **Run green and audit:** Repeat the focused suite, run `npm test`, `npm run harness-pack`, and rerun the Task 2 checks after any affected change. Audit executable files via Trail and workflow/config text search for `issue_number`, `gh issue`, `issues: write`, `demo-ready-for-agent`, `demo:harness`, `parseIssueBody`, and `liveIntent`; expect no surviving Issue execution. Check report links, run `git diff --check`, `trail build && trail build --check`, and `trail check` before committing. Explain any superseded trial learning flagged by Trail rather than rewriting the historical entry.
- [ ] **Commit** Task 3 as `Restore ShopUp pickup guidance and document first-build gaps`.

## Final Review

Execute Tasks 1–3 in order. Dispatch a fresh whole-branch `diff-reviewer` after the last task to check the approved spec, all five Review Focus cases, retained Vertex trust, and report claims. Resolve every in-scope finding and rerun affected checks. State separately what passed locally and what needs deployment or live credentials.
