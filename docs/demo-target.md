# Demo target (`dcf-demo-target`)

One-time operator setup for the [issue-driven demo harness](superpowers/specs/2026-12-15-issue-driven-demo-harness-design.md).

## Create the repo

Under the factory GitHub owner (e.g. `Prismcro`):

1. Create repository **`dcf-demo-target`** (private is fine).
2. Seed a minimal Node package:
   - `package.json` with `"test": "node --test"` (or equivalent that exits 0).
   - `src/index.js` exporting a trivial function.
   - `test/index.test.js` that asserts that function.
3. Commit `.github/workflows/dcf-demo-auto-review.yml` so `GITHUB_TOKEN` posts a PR comment containing `DCF_FORMAL_REVIEW: APPROVE` on branches starting with `dcf/` (second identity for G6). Prefer a real APPROVE via `DCF_DEMO_REVIEW_TOKEN` when the org allows Actions to approve PRs.
4. Create a PAT with `contents` + `pull_requests` write on the target and store it as factory-repo secret `DCF_DEMO_TARGET_TOKEN` (see `docs/environment-variables.md`). Optional: also set `DCF_DEMO_REVIEW_TOKEN` to a **different** user/App instead of relying on auto-review.

The harness **does not** create the org repo. If the target is missing, the workflow comments on the Issue and fails.

## Secrets / vars on the factory repo

| Name | Kind |
| --- | --- |
| `DCF_DEMO_TARGET_TOKEN` | Secret — PAT/App that can push and open PRs on `dcf-demo-target` (not used for factory Issue comments) |
| `DCF_DEMO_REVIEW_TOKEN` | Secret (optional) — identity that can submit formal PR reviews; **must not** be the PR author. If unset, the harness waits for a foreign APPROVE (target auto-review workflow) |
| `DCF_DEMO_TARGET_REPO` | Variable — default `Prismcro/dcf-demo-target` (must not be the factory repo) |
| `DCF_DEMO_PROVIDER` | Variable — `stub` \| `anthropic` \| `openai` \| `vertex` (live Vertex requires activation after smoke; see `docs/vertex-ai-bootstrap.md`) |
| `DCF_DEMO_WRITER_MODEL` | Variable — writer + rework (Vertex: `muse-ember-1.1` from tofu sync) |
| `DCF_DEMO_REVIEWER_MODEL` | Variable — reviewer (Vertex: `gemini-3.7-flash` from tofu sync) |
| `DCF_DEMO_MODEL` | Variable — optional shared fallback if a role var is unset |
| `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` | Secret — when provider is `anthropic` or `openai` |

Live **Vertex** inference uses Google OIDC (`VERTEX_INVOKE_WIF_PROVIDER`) on the harness workflows; no API keys on the factory repo for Vertex. Per-environment GitHub variables are synced from OpenTofu outputs — see `docs/environment-variables.md` (Vertex section).

## Manual check

1. Open an Issue on `dark-code-factory` with plain-words, **Done when**, and Allowed paths (start as `needs-triage`).
2. Label `ready-for-agent`.
3. Expect Issue comments (started, PR URL), a PR on `dcf-demo-target`, **at least one formal review** (auto-review bot or `DCF_DEMO_REVIEW_TOKEN`), rework comments if `REQUEST_CHANGES`, then “ready for your merge” or budget-exhausted handoff.

Prod harness: workflow **`demo-ready-for-agent-prod`** (`workflow_dispatch`, GitHub `prod` environment) after Vertex activation on prod.