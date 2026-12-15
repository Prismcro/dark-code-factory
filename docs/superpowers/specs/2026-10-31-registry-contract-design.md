# Registry contract

Date: 2026-10-31

Status: approved

Revised: 2026-10-31. The parent intake change applies here. Claim matches two markdown attachment names. The spec file's name contains `spec` and not `plan`. The architecture file's name contains `plan` and not `spec`. The match ignores case. This contract does not read headings or the description. A gzip handoff is optional and is not an input. A missing gzip is not a refusal.

Parent: [2026-10-25-dcf-control-plane-design.md](2026-10-25-dcf-control-plane-design.md) (approved). If they disagree, the parent wins. Drawings: [docs/ARCHITECTURE.md](../../ARCHITECTURE.md) sheets 06, 07, and 17.

## Intent

The first code in the factory is the allowlist and the plan contract, as pure functions. A later sync job and the claim step call them. This slice does the deciding. It does not talk to ShopUp, GitHub, or Supabase.

## Goals

- Turn a `projects/<board name>.yaml` file plus caller-supplied evidence into an accepted project, or one typed refusal.
- Pin the repository as `{owner}/{board name}` and refuse a name that no longer matches that pin.
- Turn attachment names into the spec file and the architecture file, or name each role that is missing or matched more than once.

## Non-goals

- HTTP, cron, Supabase writes, App installation, and default-branch rulesets.
- Storing the spec file, the architecture file, or the gzip, and posting a comment on the ticket. A missing gzip is not a refusal this contract returns.
- Setting ESCALATED or returning a ticket to ARCHITECTURE. The caller does that from a refusal. A missing or ambiguous file is the caller's escalate. A heading is not a refusal.
- Matching `Allowed paths` globs, or deciding whether `Done when` is an HTTP request or one of `checks`.
- Registering a real board. Tests pass file text and evidence in.

## Anti-goals

- A check that opens a network connection or reads a secret.
- A matcher that treats a heading inside a file as the file's name.
- Reading a ShopUp board's `repo` field. The caller passes the board id and the board name only.

## Constraints

- A project is registered, never discovered. The routing key is the board name. The repository address is `{owner}/{board name}`. The owner is one factory setting.
- The factory repository is never a build target.
- The merge switch defaults to off. A project with no token cap uses 200,000.
- The sync accepts a file only when the board exists, the repository exists, the App is installed on it, the board name equals the repository name, the repository is not this factory repository, and the `run` block is well-formed.
- At claim, the current board name is compared to the pinned repository. This function returns the mismatch. It does not create a run.
- A markdown name is the spec file when it contains `spec` and not `plan`, and the architecture file when it contains `plan` and not `spec`. Exactly one of each. The match ignores case. A heading is not read.

## Approaches

Three cuts of the first plan were considered.

**Registry contract.** Pure checks over a project file, evidence, and plan markdown. Live accounts stay outside.

**Bootstrap, then a live sync.** An App manifest and a Supabase schema, then real ShopUp and GitHub calls. Blocked until consent and tokens exist.

**All of the registry at once.** Files, parser, live sync, claim-time effects, and the ruleset together. The ruleset depends on the App and on the merge work later in the build order.

**Chosen: registry contract.** It is the piece the parent says must exist before claim, and it can be tested with fixtures. There is no planning dialog in this contract.

## Project file

One file per project, `projects/<board name>.yaml`. **Call:** the filename stem equals the board name, so a review of the file is a review of that board.

```yaml
board_id: "<id>"
repo: "<owner>/<board name>"
merge_switch: false
token_cap: 200000
run:
  setup: "npm ci"
  boot: "npm start"
  ready:
    path: "/health"
    timeout_seconds: 30
  env: {}
  services: []
  checks: []
```

`board_id` is a string. **Call:** the caller stringifies whatever ShopUp returns. `merge_switch` may be omitted and then is false. `token_cap` may be omitted and then is 200000. A present `token_cap` is an integer greater than or equal to 1.

`repo` is the pin. The name segment is the part after the single `/`.

## Evidence and settings

The caller fetches these. The contract only reads them.

- **Board.** `{ id, name }` or absent.
- **Repository.** Whether it exists, and whether the App is installed on it.
- **Settings.** The factory owner, and the factory repository as `owner/name`.

## Accept or refuse a project

One function. Inputs are the file path, the file text, the evidence, and the settings. Output is the accepted project (board id, board name, `owner/name`, merge switch, token cap, `run` block) or exactly one refusal. **Call:** the first failure in this order wins.

1. `board_name_illegal` — the filename stem is empty, `.`, `..`, or contains `/`. Those strings cannot be a single repository name.
2. `project_malformed` — the YAML is not the shape above, the filename stem differs from the name segment of `repo`, a required `run` string is empty, or `token_cap` is present and not an integer ≥ 1.
3. `board_missing` — no board was supplied.
4. `board_id_mismatch` — the supplied board id differs from the file.
5. `repo_missing` — the repository does not exist.
6. `app_not_installed` — the App is not installed on it.
7. `pin_mismatch` — `repo` is not `{factory owner}/{board name}`.
8. `factory_repo` — `repo` is the factory repository.

The accepted board name is the evidence board's name, which step 7 has already required to be the pin's name segment.

**Call:** `run` is well-formed when `setup`, `boot`, and `ready.path` are non-empty strings, `ready.timeout_seconds` is an integer ≥ 1, `env` is a map of strings to strings, and `services` and `checks` are lists of non-empty strings. Omitted `env`, `services`, and `checks` are empty. The contract does not try to tell a secret from an ordinary string. A person reviewing the file is that control.

**Call:** `timeout_seconds` is seconds. The boot that uses it comes in a later slice.

## Claim-time pin check

A second function. Inputs are the pinned `owner/name`, the current board (or its absence), and the factory owner. It returns accepted, or one refusal:

- `board_missing` when the board is absent.
- `pin_mismatch` when `{factory owner}/{current board name}` is not the pinned repository.

No other project fields are re-checked here. A rename cannot produce a new repository address.

## Ticket files

Input is the attachment names. One function, `matchTicketFiles`. Gzip, storage, file bytes, and the ticket description are outside this function. A missing gzip is not a refusal. A file that will not open is the caller's `unavailable`, not this function's.

**Call:** a name counts only when it ends in `.md`, ignoring case. It is the spec file when the name contains `spec` and not `plan`. It is the architecture file when the name contains `plan` and not `spec`. Any other characters in the name are allowed (`feature-spec.md`, `checkout-plan.md`). A name that contains both words counts as neither.

Output is `ok` with the two original names, or `unavailable` listing each role that is absent or matched more than once, in the order `spec`, then `architecture`. Headings are not read.

## Left to the builder

- Where the source files live, and which YAML library reads the file.
- The test command, using the language already chosen below.

**Call:** TypeScript on Node, with the built-in test runner. The same functions are what the Worker and the sync job will call later. No Worker runtime in this slice.

## Test bar

Fixtures cover each refusal in the project order, both claim refusals, a spec name and an architecture name that are not exactly `spec.md` and `plan.md`, a name match that ignores case, zero matches, more than one match, a name that contains both words, and a file whose ShopUp `repo` field is never consulted because it is not an input. A missing gzip is not a fixture, because it is not an input. Headings are not a fixture.
