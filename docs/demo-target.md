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

## Manual check

1. Open an Issue on `dark-code-factory` with plain-words, **Done when**, and Allowed paths.
2. Label `ready-for-agent`.
3. Expect Issue comments (started, PR URL), a PR on `dcf-demo-target`, at least one formal review, and rework comments if REQUEST_CHANGES.
