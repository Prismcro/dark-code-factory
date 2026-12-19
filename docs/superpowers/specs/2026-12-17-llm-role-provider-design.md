# LLM role provider

Date: 2026-12-17

Status: draft (awaiting partner approval)

Parent: [2026-10-25-dcf-control-plane-design.md](2026-10-25-dcf-control-plane-design.md). Demo consumer: [2026-12-15-issue-driven-demo-harness-design.md](2026-12-15-issue-driven-demo-harness-design.md). Product **N4** stays: the later build harness may keep Claude as its configured model; this design does not change ShopUp intake, claim, or F4 workflow shape.

## Intent

Give the factory one completion call that does not care which model or vendor is behind a named role. The demo harness is the first caller. The later build job can use the same module. You (or an agent editing files and env) set provider and model per role. Adding a role is adding a named slot, not a new TypeScript union.

## Why

Writer and reviewer already share `complete()` in `src/demo/provider.ts`, but the vendor is one process-wide switch (`DCF_DEMO_PROVIDER`), OpenAI is pinned to `https://api.openai.com/v1/chat/completions`, and roles are the hard-coded pair `"writer" | "reviewer"`. Changing a model today means Actions variables and a global provider. The factory needs a shared door for Anthropic Messages and any OpenAI-compatible chat endpoint, with per-role provider and model, and a cheap way to add another named role.

## Goals

- **G1.** One call: `complete({ role, system, messages })` returns `{ text, usage? }`. Callers do not branch on vendor.
- **G2.** Two live forms behind that call: Anthropic Messages API, and OpenAI-compatible `POST {base}/chat/completions`.
- **G3.** Each role has its own provider and model. Writer and reviewer may differ in the same run.
- **G4.** A new role is a config/env slot. No TypeScript change is required to *register* the slot. Something still has to *call* that role.
- **G5.** Easy setup: committed role map plus env overlay. Keys stay secrets, one per live form.
- **G6.** Demo harness (writer, reviewer, rework) uses this module. Existing demo tests that stub the provider still run without live keys.
- **G7.** Missing role, unknown provider, missing key, or non-OK HTTP fails with a clear error. No silent fallback to another vendor.

## Non-goals

- **N1.** Smart key pools, rotation, failover, or quota routing.
- **N2.** Changing provider or model in the middle of a run, or under an in-flight HTTP request.
- **N3.** Streaming, tool calling, vision, or structured-output APIs.
- **N4.** Making a new role automatically join the Issue → PR loop.
- **N5.** Wiring F4 CODE GEN, Worker credentials handoff, or replacing product **N4** (Claude as the product default).
- **N6.** Official vendor SDKs or a multi-provider framework.

## Anti-goals

- **AG1.** Callers import Anthropic or OpenAI request shapes.
- **AG2.** A new role name requires editing a TypeScript role union.
- **AG3.** Secrets in the role map, Issue body, or Actions variables.
- **AG4.** A compatible-host call that still hits only `api.openai.com` with no way to set the base URL.

## Constraints

- Node 22, TypeScript via `--experimental-strip-types`, `fetch` already used. Runtime dependency stays `yaml` only.
- Live demo secrets today: `ANTHROPIC_API_KEY`, `OPENAI_API_KEY`. Product Worker secret `CLAUDE_API_KEY` is a later F4 concern; this module reads `ANTHROPIC_API_KEY` for the Anthropic form unless a builder call below says otherwise.
- Bootstrap forbids factory secrets as Actions secrets for the *product* path. The demo harness already uses Actions secrets for model keys; this change does not move those.
- Update `docs/environment-variables.md` (and demo operator docs that name provider vars) when names are added, renamed, or retired.
- Config is read when the process starts (or on first `complete()` in that process). A later file or env edit applies on the next process, not mid-run.
- Stub remains a provider for tests and the current demo default.

## Approaches

1. **Lift the current fetch adapters** into a shared module, YAML role map, env overlay. **Chosen.** Matches one call, two forms, no new packages, reuses working demo HTTP.
2. **Official `openai` and `@anthropic-ai/sdk` clients.** Rejected: new dependencies; this repo calls models with `fetch` today.
3. **Multi-provider kit (e.g. Vercel AI SDK).** Rejected: more surface than Anthropic plus OpenAI-compatible.

Partner choices already made: drop smart keys; per-role provider and model (you set them); no runtime swap; easy new roles via named slot plus `ROLE_<NAME>_PROVIDER` / `ROLE_<NAME>_MODEL`; shared factory module, demo first; build approach 1.

## Design

### Module

New shared module under `src/llm/` (exact filenames left to the builder). `src/demo/provider.ts` becomes a thin re-export or demo-only stub helper so existing demo imports can move in one pass. The completion implementation lives in `src/llm/`, not under `src/demo/`.

### Call

```text
complete({ role, system, messages }) → { text, usage? }
```

- `role` is a non-empty string naming a configured slot.
- `system` is a string. `messages` are `{ role: "user" | "assistant", content: string }[]` (same spirit as today; unknown chat roles map to `user` as today).
- The call resolves that role’s provider, model, and optional base URL, then dispatches.
- Callers do not pass a model id. Passing a raw model id is out of scope for v1 (builder may keep an internal helper).

### Providers

| `provider` | HTTP | Auth | Default endpoint |
| --- | --- | --- | --- |
| `anthropic` | `POST {base}/messages` with `anthropic-version: 2023-06-01`, `max_tokens: 8192` as today | `x-api-key: ANTHROPIC_API_KEY` | `https://api.anthropic.com/v1` |
| `openai` | `POST {base}/chat/completions` | `Authorization: Bearer OPENAI_API_KEY` | `https://api.openai.com/v1` |
| `stub` | none | none | n/a |

`openai` means the OpenAI-compatible form, including non-OpenAI hosts. Base URL is the `/v1` root (no trailing slash required; builder normalizes). Path suffixes stay `/messages` and `/chat/completions`.

Stub behavior stays demo-shaped: if `system` matches `/code reviewer/i`, return the current stub APPROVE text; otherwise return the current stub diff. That keeps harness tests offline. A later non-demo stub can be a separate provider value; not v1.

### Role map

Committed file: `llm-roles.yaml` at the repo root.

```yaml
roles:
  writer:
    provider: stub
    model: stub
  reviewer:
    provider: stub
    model: stub
```

Shipped defaults match today’s demo default (`stub`). Live Anthropic demo is an env/Actions overlay, same as today, not a silent live default in git.

Each role entry:

- `provider`: `stub` \| `anthropic` \| `openai` (required after overlay)
- `model`: non-empty model id (required after overlay)
- `base_url`: optional; used by `openai` and `anthropic`; omit for the defaults above

Unknown keys in a role entry fail load.

### Env overlay

For role name `writer`, overlay vars are `ROLE_WRITER_PROVIDER`, `ROLE_WRITER_MODEL`, `ROLE_WRITER_BASE_URL`. Rule: uppercase the name; replace any character that is not `A-Z`, `0-9` with `_`. Empty string counts as unset.

Precedence, last wins:

1. `llm-roles.yaml`
2. Legacy demo vars, **only** for roles `writer` and `reviewer`, so current Actions config keeps working:
   - `DCF_DEMO_PROVIDER` sets provider for both roles if the role-specific provider is unset
   - `DCF_DEMO_MODEL` sets model for a role if that role’s model is unset
   - `DCF_DEMO_WRITER_MODEL` / `DCF_DEMO_REVIEWER_MODEL` set that role’s model
3. `ROLE_<NAME>_*` (wins over yaml and legacy)

A role that exists only in env (both `ROLE_<NAME>_PROVIDER` and `ROLE_<NAME>_MODEL` set) is a valid new slot. A role missing provider or model after overlay fails when resolved.

Rework uses role `writer` unless `llm-roles.yaml` or env defines `rework`. If `rework` is defined, rework calls use `rework`; otherwise `writer`.

### Keys

- Anthropic form: `ANTHROPIC_API_KEY` required.
- OpenAI form: `OPENAI_API_KEY` required.
- Stub: no key.
- One key per form, shared by every role on that form. No per-role keys in v1.
- Compatible hosts that need a different key still use `OPENAI_API_KEY` in v1 (operator puts that host’s key in that secret). Per-role keys are later.

### Demo wiring

- Harness start comment prints each role used: name, provider, model (and base URL if set). No secrets.
- Workflow may keep passing legacy `DCF_DEMO_*` vars. It should also pass `ROLE_*` when those Actions variables exist. Builder documents both.
- `package.json` test script must include the new tests.

### Docs

- `docs/environment-variables.md`: role map path, `ROLE_*`, keys, legacy `DCF_DEMO_*` overlay, demo vs later F4.
- `docs/demo-target.md`: operator table updated to per-role provider/model.

## Success criteria

- Demo writer and reviewer can run on different providers in one process (stub tests plus a unit test with mocked `fetch` for mixed `anthropic` / `openai`).
- OpenAI-form request URL is `{base_url}/chat/completions` when `base_url` is set.
- Adding `ROLE_TRIAGE_PROVIDER` and `ROLE_TRIAGE_MODEL` makes `complete({ role: "triage", ... })` resolve without a TypeScript role-union edit.
- Unknown role or missing key throws; it does not call the other vendor.
- `npm test` stays green with stub defaults and no live keys.
- Env inventory docs match the names the code reads.

## Builder calls (settled here)

1. **Config path:** `llm-roles.yaml` at repo root.
2. **Legacy overlay:** keep `DCF_DEMO_*` for `writer` / `reviewer` so current demo Actions vars keep working; `ROLE_*` wins.
3. **Anthropic key name in this module:** `ANTHROPIC_API_KEY`. Mapping Worker `CLAUDE_API_KEY` is F4, not this slice.
4. **OpenAI-compatible auth:** `OPENAI_API_KEY` for every `openai` role in v1.
5. **Resolution time:** load map + env once per process (first use or startup). No file watch.
6. **HTTP stack:** continue `fetch`. No retries in v1 beyond what `fetch` does. Non-OK → throw with status and body text, as today.
7. **Stub:** keep current demo stub strings and the reviewer `system` sniff.
8. **Tests:** mock `fetch` for live forms; do not require billed keys in CI.

## What this leaves to the builder

- Exact files under `src/llm/` and whether `src/demo/provider.ts` re-exports or callers switch imports.
- YAML load error text and base URL slash normalization.
- Whether the demo workflow enumerates `ROLE_WRITER_*` / `ROLE_REVIEWER_*` in addition to legacy vars, as long as overlay precedence holds.
- Test file layout under `test/`.

## Tracer

First kept slice: shared `complete({ role, ... })` resolves `writer` from yaml+env, stub path works, demo writer still produces a diff in existing stub tests. Live Anthropic/OpenAI adapters and mixed-role reviewer land in the same plan after that slice is green, not as a types-only scaffold.
