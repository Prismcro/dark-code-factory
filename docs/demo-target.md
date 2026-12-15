# Demo target (`dcf-demo-target`)

One-time operator setup for the [issue-driven demo harness](superpowers/specs/2026-12-15-issue-driven-demo-harness-design.md).

## Create the repo

Under the factory GitHub owner (e.g. `Prismcro`):

1. Create repository **`dcf-demo-target`** (private is fine).
2. Seed a minimal Node package:
   - `package.json` with `"test": "node --test"` (or equivalent that exits 0).
   - `src/index.js` exporting a trivial function.
   - `test/index.test.js` that asserts that function.
3. Install the factory GitHub App on this repo, **or** create a PAT with `contents` + `pull_requests` write and store it as a factory-repo Actions secret (see `docs/environment-variables.md`).

The harness **does not** create the org repo. If the target is missing, the workflow comments on the Issue and fails.

## Secrets / vars on the factory repo

| Name | Kind |
| --- | --- |
| `DCF_DEMO_TARGET_TOKEN` | Secret — PAT/App that can push and open PRs on `dcf-demo-target` (not used for factory Issue comments) |
| `DCF_DEMO_REVIEW_TOKEN` | Secret — identity that can submit formal PR reviews on the target; **must not** be the same as the PR author used by `DCF_DEMO_TARGET_TOKEN` |
| `DCF_DEMO_TARGET_REPO` | Variable — default `Prismcro/dcf-demo-target` (must not be the factory repo) |
| `DCF_DEMO_PROVIDER` | Variable — `stub` \| `anthropic` \| `openai` |
| `DCF_DEMO_MODEL` | Variable — model id when not stub |
| `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` | Secret — when provider is live |

Factory Issue comments use the workflow `GITHUB_TOKEN` (`FACTORY_TOKEN`).

## Manual check

1. Open an Issue on `dark-code-factory` with plain-words, **Done when**, and Allowed paths (start as `needs-triage`).
2. Label `ready-for-agent`.
3. Expect Issue comments (started, PR URL), a PR on `dcf-demo-target`, **at least one formal review**, rework comments if `REQUEST_CHANGES`, then “ready for your merge” or budget-exhausted handoff.
