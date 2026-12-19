# ShopUp-only factory rollback

## Intent

End the GitHub Issues trial. ShopUp board `dark-code-factory` (103) is the source of truth for factory-repo backlog and agent pickup. Product builds are driven only by ShopUp tasks in `Ready to Build` on registered boards. That is the intended trigger contract, not a claim that the trigger is already wired. GitHub remains the home for repositories, Actions, and PR review. The factory repository itself remains ineligible as a build target.

## Approaches

1. **Targeted rollback and gap report (selected).** Retire the Issue queue and Issue demo now, preserving shared build tooling. Document the work that remains before a ShopUp-triggered build can run.
2. **Cut over after a live ShopUp build.** Wire and prove the replacement before deleting the demo. This avoids an interval without a runnable build demo, but adds control-plane implementation and a live run to the rollback.

## Scope

- Remove both the automatic Issue demo workflow and the manually dispatched prod workflow that takes an Issue number. Remove their Issue fetch, parsing, label gates, comments, demo-specific approvals, and dedicated tests and configuration. Check for remaining callers and remove obsolete Issue-workflow entries from CI, environment sync and Vertex trust definitions without removing trust that retained workflows need.
- Preserve the ShopUp registry, claim rules, holdout and harness-pack checks, and independent Vertex deploy and smoke workflows. Where the Vertex writer smoke depends on the Issue parser, have it supply a structured test task directly so it still exercises the writer and sandbox without an Issue-shaped input. No new provider or runner abstraction is needed.
- Update current agent instructions, tracker and triage guidance, operator and environment docs, and affected README and architecture guidance. Record that the trial ended. Mark trial-only specs and plans as superseded and link to current guidance; remove or clearly retire obsolete operator instructions so old steps cannot be mistaken for a supported path.
- Leave existing remote Issues, labels, secrets, deployed trust, default branches and demo repositories unchanged. Audit repository references to those resources; list any relevant operator follow-up in the report. No mirror migration, live task creation, infrastructure deployment, or live build is part of this change.

## First-build gap report

Put the report in the top-level `reports/` folder at `reports/shopup-first-build-gap-analysis.md` and link to it from the README and any operator guidance it supersedes. For each stage, cite evidence from the post-rollback tree, distinguish logic or tests that already exist from runtime wiring that is missing or unverified, and give the smallest next step and a verification check.

Cover registration and credentials for one non-factory target; polling and claiming one ShopUp `Ready to Build` task with durable ownership; retrieving and validating its spec and plan attachments; dispatching and binding one authenticated Actions run; and generating and testing a code change, opening a PR and linking the result back to the ShopUp task. Identify what ensures a retry does not start a duplicate run or leave a task claimed indefinitely, and what an operator can inspect after a failure.

The milestone is one traceable ShopUp task producing one bound run and a tested code diff in a PR awaiting human review. Full registry sync is not a prerequisite if one legitimate target can be seeded using the existing registry contract. Automated merge and post-merge lessons are not prerequisites.

## Rollback verification

- Verify no executable path uses an Issue as a job input, trigger, queue or progress channel, and no active documentation instructs agents to use Issues for pickup. Historical explanations of the retired trial are allowed.
- Run the repository's relevant checks for the ShopUp registry and claim rules, retained writer/sandbox behavior, CI and harness pack. Validate the changed workflow, environment sync and trust definitions. Distinguish local verification from anything needing live credentials or deployment.
- Confirm the report names the actual first-build blockers and a concrete end-to-end pass condition, without representing the build as already working.
