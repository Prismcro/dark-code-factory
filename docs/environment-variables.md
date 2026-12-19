# Environment variables

Living inventory of every env var / secret this factory needs. **Update this file whenever a seam adds, renames, or retires a variable.**

For each entry: **Who creates** it, **Where** it is created / stored, and **How** it is used.

Last reviewed: 2026-12-15 (who/where/how per var; F0 bootstrap live).

## How values are loaded locally

| Mechanism | Path | Notes |
| --- | --- | --- |
| Template | [`.env.example`](../.env.example) | Committed placeholders + defaults. Copy to `.env`. |
| direnv | `.envrc` → `dotenv` | Loads gitignored `.env` only while cwd is this repo (or a child). Run `direnv allow` once. |
| OpenTofu | `TF_VAR_*` from the process env | Set in `.env` (or export) before `cd infra && tofu apply`. |
| Cloudflare Worker | secrets + plain_text bindings | Runtime destination for factory secrets. |
| GitHub Actions | repository **variables** only | Non-secret config mirrors. **No** factory secrets (bootstrap amendment). |

Do **not** commit `.env`, `*.tfvars`, `infra/*.tfstate*`, or `infra/.memory/`.

When syncing live hosts: **create missing only — never overwrite** an existing Worker secret or Actions variable.

Empty operator secret `TF_VAR_*` values **must not** clear Cloudflare secrets. Checksums under `infra/.memory/*.sha` remember the last written value.

---

## Spotlight: `TF_VAR_github_app_private_key`

| | |
| --- | --- |
| **Who creates the PEM?** | **GitHub**, not the operator and not OpenTofu. GitHub mints the private key exactly once when the App is created via the [manifest flow](https://docs.github.com/en/apps/sharing-github-apps/registering-a-github-app-from-a-manifest). |
| **Where is it created?** | During `tofu apply`, `infra/github.tf` runs `infra/scripts/github-app.ts`. On first create (`infra/.memory/github_app_id` absent), the script opens a browser, posts `infra/app-manifest.json`, then calls `POST https://api.github.com/app-manifests/{code}/conversions`. The JSON response includes `pem`. The script immediately PUTs it to Cloudflare Worker secret `GITHUB_APP_PRIVATE_KEY`, briefly writes `infra/.memory/github_app_private_key.pem` (mode `0600`), and **deletes that file** after a successful factory-repo install (`recordFactoryInstall`). OpenTofu state does **not** store the PEM. |
| **What is `TF_VAR_github_app_private_key` then?** | An **optional operator re-seed / rotate** input (OpenTofu `var.github_app_private_key`, default `""`). You only set it in `.env` when the live Worker secret must be replaced, or when install confirmation needs the PEM but the temp `.pem` file is already gone. Empty = leave the current Worker secret (checksum memory). |
| **How is it used?** | (1) **Create path:** PEM from GitHub → `putWorkerSecret("GITHUB_APP_PRIVATE_KEY", …)` and temporary disk for install. (2) **Install path:** `privateKeyForInstall(TF_VAR_…, savedPrivateKey)` → signs App JWTs (`appJwt`) to read the App slug and list installation repos until `FACTORY_REPOSITORY` is included. (3) **Re-seed path:** non-empty `TF_VAR_…` → `infra/secrets.tf` checksum → `put-worker-secret.ts` → Worker secret. (4) **Enabled pilot:** the Worker reads `GITHUB_APP_PRIVATE_KEY` to mint installation tokens for dispatch and phase-scoped credentials. **Never** stored as a GitHub Actions secret. |

---

## 1. Operator local env (`.env`)

Loaded by direnv. Used by the machine that runs `tofu apply` and bootstrap scripts.

### `CLOUDFLARE_API_TOKEN`

| | |
| --- | --- |
| **Who creates** | Operator, in the [Cloudflare API tokens](https://dash.cloudflare.com/profile/api-tokens) UI (Workers Scripts Edit + account read as needed). |
| **Where** | Operator’s Cloudflare account → copied into gitignored `.env`. Not a Worker secret. |
| **How used** | Authenticates the Cloudflare OpenTofu provider (`infra/versions.tf`); required by the fail-fast gate in `infra/secrets.tf`; Bearer token for `infra/scripts/put-worker-secret.ts` secret PUTs. Required every apply. |

### `SUPABASE_ACCESS_TOKEN`

| | |
| --- | --- |
| **Who creates** | Operator, in [Supabase account access tokens](https://supabase.com/dashboard/account/tokens). |
| **Where** | Operator’s Supabase account → `.env`. Not a Worker secret. |
| **How used** | Authenticates the Supabase OpenTofu provider; required by the fail-fast gate in `infra/secrets.tf`. Required every apply. |

### `TF_VAR_cloudflare_account_id`

| | |
| --- | --- |
| **Who creates** | Cloudflare (assigns Account ID); operator copies it. |
| **Where** | Cloudflare dashboard → Account → `.env` as `TF_VAR_*` → OpenTofu `var.cloudflare_account_id`. |
| **How used** | Targets the Worker script and secret API paths (`infra/worker.tf`, `put-worker-secret.ts`). Mirrored on GitHub Actions as variable `CLOUDFLARE_ACCOUNT_ID` (non-secret). |

### `TF_VAR_supabase_organization_id`

| | |
| --- | --- |
| **Who creates** | Supabase (org id/slug); operator copies it. |
| **Where** | Supabase org settings → `.env` → `var.supabase_organization_id`. |
| **How used** | Creates/owns `supabase_project.factory` (`infra/supabase.tf`). Mirrored as Actions variable `SUPABASE_ORGANIZATION_ID`. |

### `TF_VAR_region`

| | |
| --- | --- |
| **Who creates** | Operator chooses (e.g. `eu-west-3`). |
| **Where** | `.env` → `var.region`. Default in `.env.example`: `us-east-1`. |
| **How used** | Supabase project region (`infra/supabase.tf`). Mirrored as Actions variable `REGION`. |

### `TF_VAR_github_owner`

| | |
| --- | --- |
| **Who creates** | Operator (GitHub org or user that owns the factory). |
| **Where** | `.env` → `var.github_owner` → also passed into `github-app.ts` via `infra/github.tf`. |
| **How used** | Manifest registration URL and install confirmation target org. Mirrored as Actions variable `FACTORY_GITHUB_OWNER`. |

### `TF_VAR_factory_repository`

| | |
| --- | --- |
| **Who creates** | Operator (`owner/name` of this factory repo). |
| **Where** | `.env` → `var.factory_repository` → `github-app.ts`. |
| **How used** | Success criterion for App install (`installationIsFactory`); homepage URL on the manifest. Mirrored as Actions variable `FACTORY_REPOSITORY`. |

### `TF_VAR_claude_api_key`

| | |
| --- | --- |
| **Who creates** | Operator, in [Anthropic Console](https://console.anthropic.com/) (dedicated key + spend limit). Anthropic issues the key; bootstrap only places it. |
| **Where** | `.env` (optional) → `var.claude_api_key` → checksum `infra/.memory/claude_api_key.sha` → Worker secret `CLAUDE_API_KEY`. |
| **How used** | Non-empty value triggers checksum-gated PUT via `put-worker-secret.ts`. Empty leaves the live Worker secret. Later: Worker / credentials handoff to build jobs (not Actions repo secret). |

### `TF_VAR_shopup_token`

| | |
| --- | --- |
| **Who creates** | Operator / ShopUp admin for the factory API account ([tasks.shopup.vip](https://tasks.shopup.vip)). |
| **Where** | `.env` (optional) → `var.shopup_token` → checksum → Worker secret `SHOPUP_TOKEN`. |
| **How used** | Same checksum-gated PUT pattern. Later: Worker claim loop / ShopUp API. Never a GitHub Actions secret. |

### `TF_VAR_github_app_private_key`

See [Spotlight](#spotlight-tf_var_github_app_private_key) above.

| | |
| --- | --- |
| **Who creates** | **GitHub** mints the PEM on App create. Operator only pastes it into this env var for **re-seed / install recovery**. |
| **Where** | First write: GitHub manifest conversion → Worker secret (+ brief `infra/.memory/github_app_private_key.pem`). Re-seed: operator `.env` → `var.github_app_private_key` → checksum PUT. |
| **How used** | App JWT signing during install; Worker secret for later installation-token minting. Empty = leave live secret. |

---

## 2. Cloudflare Worker bindings (runtime)

Worker script name: `dark-code-factory`. Bound by bootstrap; consumed by later Worker logic (claim / credentials). Today the script is still a 404 shell.

### Plain text

#### `SUPABASE_URL`

| | |
| --- | --- |
| **Who creates** | Derived by OpenTofu after Supabase project create (not typed by the operator). |
| **Where** | `infra/worker.tf` `plain_text` binding: `https://${supabase_project.factory.id}.supabase.co`. Also mirrored as Actions variable `SUPABASE_URL`. |
| **How used** | Worker (and operators) address the Supabase project HTTP API. Not a secret. |

### Secrets (`secret_text`)

#### `CLAUDE_API_KEY`

| | |
| --- | --- |
| **Who creates** | Anthropic (key material); operator supplies via `TF_VAR_claude_api_key`; `put-worker-secret.ts` writes the Worker secret. |
| **Where** | Cloudflare Worker secrets for script `dark-code-factory`. |
| **How used** | Later: credentials handoff so a build job can call Claude without storing the key in Actions. |

#### `SHOPUP_TOKEN`

| | |
| --- | --- |
| **Who creates** | ShopUp; operator supplies via `TF_VAR_shopup_token`; checksum PUT writes Worker secret. |
| **Where** | Cloudflare Worker secrets. |
| **How used** | Later: Worker ShopUp API (list / claim / move tickets). |

### Live pilot operator commands

These settings are for `scripts/pilot-probe.ts shopup` and `scripts/pilot-seed.ts`.
The probe makes read-only calls. The seed validates first; only `--apply` inserts
the registry row. Use a disposable board and repo, not board 103.

| Variable | Origin and use |
| --- | --- |
| `SHOPUP_ORIGIN`, `SHOPUP_WORKSPACE_ID`, `SHOPUP_TOKEN` | ShopUp workspace and dedicated factory token; origin defaults to `https://tasks.shopup.vip`. |
| `PILOT_SHOPUP_BOARD_ID`, `PILOT_SHOPUP_TASK_ID` | Actual disposable ShopUp board ID and optional card ID for probing attachment bytes. |
| `PILOT_FACTORY_OWNER`, `PILOT_FACTORY_REPO` | Approved GitHub owner and `owner/name` of the factory repository; seed only. |
| `PILOT_FACTORY_BRANCH`, `PILOT_ACTIONS_RUN_ID` | GitHub factory default branch and optional existing pilot workflow run ID for `pilot-probe.ts github` (read-only). |
| `PILOT_WORKER_URL` | GitHub Actions variable: the Worker HTTPS origin, identical to `oidcAudience`; build, verify and publish request audience-bound identity. |
| `PILOT_WRITER_MODEL`, `PILOT_REVIEWER_MODEL` | GitHub `shopup-pilot-build` environment variables: enabled Anthropic model IDs. Also used by the local inference preflight. |
| `ANTHROPIC_API_KEY` | Spend-limited Anthropic key; store in the `shopup-pilot-build` GitHub environment only. The inference preflight can use it in the operator shell. Never pass it to the target or verification job. |
| `GITHUB_APP_ID`, `GITHUB_APP_PRIVATE_KEY` | Existing factory GitHub App credentials, supplied to the seed process without logging; verify target installation. |
| `SUPABASE_PROJECT_URL`, `SUPABASE_SERVICE_ROLE_KEY` | Pilot Supabase project's HTTPS origin and service role key; required only for seed `--apply`. |
| `PILOT_TEST_DB_URL` | Disposable local Postgres database URL, used for migration/integration tests. Omit for the lightweight test run. Never use a shared database for these tests. |

Apply the committed intake migration before seeding. To verify the SQL against
a fresh disposable database: `psql "$PILOT_TEST_DB_URL" -v ON_ERROR_STOP=1 -f infra/migrations/001_pilot_intake.sql -f infra/migrations/002_pilot_build.sql`, then
`node --experimental-strip-types --test test/pilot-run-store.test.ts`.

The Worker bundle comes from `npm run build:pilot-worker` before `tofu apply`.
`TF_VAR_pilot_config` becomes the non-secret `PILOT_CONFIG` binding. It is empty
by default. Set `enabled` to `"true"` only after F4 and the pilot preflight.
Set `boardId`, `workspaceId`, `ready`, `inProgress`, `escalated`, `prOpen`, `architecture`, and
`actorId` from the ShopUp pilot board and factory account, `owner` and
`factoryRepo` from GitHub, and optionally `shopUpOrigin` from the ShopUp service.
Seed with `node --experimental-strip-types scripts/pilot-seed.ts <registry-file> --apply`
to pin GitHub's numeric target repository ID. Re-seed earlier pilot registrations
that did not record this ID; the Worker refuses job credentials without it.
`factoryBranch` is the actual default branch on GitHub and `oidcAudience` is the
HTTPS origin of the deployed Worker. Set `appActorId` only after independently
verifying that GitHub attributes dispatches to the dedicated App actor ID; it
permits provenance-checked fallback when the dispatch response is lost.
`PILOT_QUEUE` is the OpenTofu-created Cloudflare queue binding. Cron ticks every
two minutes; queue batches contain one task, with four retries 30 seconds apart
and a dead-letter queue. Unstarted claims time out after 15 minutes; an
ambiguous write remains recorded and single-flight until reconciled.
The pilot target listens on port 3000 in an isolated Docker network. Its
registry setup must work without network egress or real app credentials. Any
declared service images are attached as `service-1`, `service-2`, and so on.
Set `PILOT_TEST_DOCKER=1` for the opt-in local verifier integration test. It
requires Docker and the `node:22-bookworm-slim` image.

#### `GITHUB_APP_PRIVATE_KEY`

| | |
| --- | --- |
| **Who creates** | **GitHub** (manifest conversion `pem`). Written by `github-app.ts` on first create; optionally re-seeded via `TF_VAR_github_app_private_key`. |
| **Where** | Cloudflare Worker secrets. Not in tfstate; not in Actions. |
| **How used** | Sign GitHub App JWTs → installation tokens for factory/target repo access (credentials seam). |

#### `GITHUB_APP_ID`

| | |
| --- | --- |
| **Who creates** | GitHub (numeric App id in manifest conversion response). |
| **Where** | Written by `github-app.ts` to Worker secret and to `infra/.memory/github_app_id`. May also appear in OpenTofu-adjacent memory; id is not a key. Mirrored as Actions variable `FACTORY_GITHUB_APP_ID` (GitHub forbids `GITHUB_` prefix on Actions vars). |
| **How used** | JWT `iss` claim for App authentication; identifies the App in API calls. |

#### `SUPABASE_DB_PASSWORD`

| | |
| --- | --- |
| **Who creates** | OpenTofu `random_password.database` (`infra/supabase.tf`). |
| **Where** | Held in local `infra/terraform.tfstate`; checksum PUT → Worker secret. Not in operator `.env`. |
| **How used** | Database auth for project create and vector extension provisioner; Worker may use it for direct DB access in later seams. |

#### `SUPABASE_SERVICE_ROLE_KEY`

| | |
| --- | --- |
| **Who creates** | Supabase (project API keys). Read via `data.supabase_apikeys.factory` (legacy keys enabled on the project). |
| **Where** | Checksum PUT → Worker secret. Not in operator `.env`. |
| **How used** | Worker privileged Supabase API access (bypass RLS) for factory tables in later seams. |

---

## 3. Apply-time only (not operator `.env`)

Injected by OpenTofu provisioners during `tofu apply`.

### `TF_VAR_supabase_db_password`

| | |
| --- | --- |
| **Who creates** | OpenTofu (`random_password.database.result`), injected into the secret PUT provisioner env. |
| **Where** | Ephemeral provisioner environment in `infra/secrets.tf` only. |
| **How used** | Feeds `put-worker-secret.ts SUPABASE_DB_PASSWORD supabase_db_password`. |

### `TF_VAR_supabase_service_role_key`

| | |
| --- | --- |
| **Who creates** | Supabase data source; injected by OpenTofu into the PUT provisioner. |
| **Where** | Ephemeral provisioner environment in `infra/secrets.tf` only. |
| **How used** | Feeds `put-worker-secret.ts SUPABASE_SERVICE_ROLE_KEY supabase_service_role_key`. |

### `SUPABASE_SESSION_POOLER_URL`

| | |
| --- | --- |
| **Who creates** | Built in `infra/supabase.tf` locals from `data.supabase_pooler.factory` (session URL, or transaction URL rewritten to `:5432`). |
| **Where** | Ephemeral env for the vector `local-exec` provisioner. |
| **How used** | `psql` over the IPv4 session pooler to run `infra/vector.sql` (`create extension vector`). |

### `TF_IN_AUTOMATION` (optional)

| | |
| --- | --- |
| **Who creates** | Operator / CI sets `1` when desired. |
| **Where** | Process env for OpenTofu. |
| **How used** | Non-interactive OpenTofu behavior (used in tests). Not a product secret. |

---

## 4. GitHub Actions repository variables

Non-secret mirrors for humans/CI discovery. **Bootstrap forbids factory secrets here.**

| Variable | Who creates | Where | How used |
| --- | --- | --- | --- |
| `CLOUDFLARE_ACCOUNT_ID` | Operator (copied from CF) | Actions repo variables | Documents / future CI targeting the CF account |
| `SUPABASE_ORGANIZATION_ID` | Operator (copied from Supabase) | Actions repo variables | Documents org for bootstrap |
| `REGION` | Operator | Actions repo variables | Documents Supabase region |
| `FACTORY_GITHUB_OWNER` | Operator | Actions repo variables | Documents App install org |
| `FACTORY_REPOSITORY` | Operator | Actions repo variables | Documents `owner/name` |
| `SUPABASE_URL` | Derived from project ref | Actions repo variables | Documents project API URL |
| `WORKER_SCRIPT_NAME` | Convention (`dark-code-factory`) | Actions repo variables | Documents Worker script name |
| `FACTORY_GITHUB_APP_ID` | GitHub (App id) | Actions repo variables | Documents App id (not the PEM) |

---

## 5. Live host status (create-only sync, 2026-12-15)

### Cloudflare Worker secrets

| Secret | Status |
| --- | --- |
| `CLAUDE_API_KEY` | present (unchanged) |
| `SHOPUP_TOKEN` | present (unchanged) |
| `SUPABASE_DB_PASSWORD` | present (unchanged) |
| `SUPABASE_SERVICE_ROLE_KEY` | present (unchanged) |
| `GITHUB_APP_ID` | created (was missing) |
| `GITHUB_APP_PRIVATE_KEY` | **missing on Worker** — local `TF_VAR_github_app_private_key` empty and temp `.pem` already discarded after install. Recover PEM from GitHub App settings (generate new key) or a secure backup, set `TF_VAR_github_app_private_key`, then checksum PUT once. |

### GitHub Actions

All eight non-secret variables in §4 were created. No Actions secrets.

---

## 6. Planned / not wired yet

| Seam | Expected surface | Status |
| --- | --- | --- |
| F2 claim loop | Worker uses existing ShopUp + Supabase + App secrets; cron/queue bindings (not new operator env) | design in progress |
| F4 build workflow | Non-secret dispatch inputs; Claude via Worker credentials endpoint | not designed |
| F4 target app `env` | Per-project registry `env:` — non-secret boot vars only | registry contract exists |
| F5 / F6 | TBD | not designed |
| Issue-driven demo harness (retired 2026-12-19) | `DCF_DEMO_TARGET_*`, issue-demo provider keys | removed from repo automation; see § Retired demo harness |

---

## Vertex AI (GitHub environment variables)

Per-environment (`dev`, `prod`). **Who creates:** OpenTofu bootstrap/deploy outputs, synced by `scripts/vertex-sync.ts`. **No** Vertex secrets in GitHub Actions. **How:** `vertex-preflight.ts` fails jobs before cloud calls when any required value is missing, blank, or `UNSET`.

| Name | Bootstrap / deploy output | How used |
| --- | --- | --- |
| `VERTEX_PROJECT_ID` | bootstrap | Google project for the environment |
| `VERTEX_WIF_PROVIDER` | bootstrap | GitHub OIDC → deploy-only WIF provider (`vertex-deploy.yml`) |
| `VERTEX_INVOKE_WIF_PROVIDER` | bootstrap | GitHub OIDC → invoke WIF provider (`vertex-smoke.yml`) |
| `VERTEX_DEPLOY_SERVICE_ACCOUNT` | bootstrap | CI deploy identity email |
| `VERTEX_INVOKE_SERVICE_ACCOUNT` | bootstrap (+ deploy verify) | Runtime inference identity email |
| `VERTEX_STATE_BUCKET` | bootstrap | Versioned OpenTofu state bucket |
| `VERTEX_LOCATION` | deploy | `global` for partner Responses routes |
| `VERTEX_RESPONSES_BASE_URL` | deploy | OpenAI publisher base URL metadata |
| `DCF_DEMO_WRITER_MODEL` | deploy | `muse-ember-1.1` |
| `DCF_DEMO_REVIEWER_MODEL` | deploy | `gemini-3.7-flash` |

Runbook: [docs/vertex-ai-bootstrap.md](vertex-ai-bootstrap.md). Sync phases: `seed` → `bootstrap` → `runtime` (no provider activation variable).

---

## Retired demo harness (issue → PR, removed 2026-12-19)

Not ShopUp claim. Historical spec: `docs/superpowers/specs/2026-12-15-issue-driven-demo-harness-design.md`. Gap report: [reports/shopup-first-build-gap-analysis.md](../reports/shopup-first-build-gap-analysis.md).

| Name | Status |
| --- | --- |
| `DCF_DEMO_TARGET_REPO`, `DCF_DEMO_TARGET_TOKEN`, `DCF_DEMO_REVIEW_TOKEN`, `DCF_DEMO_REVIEW_WAIT_MS`, `DCF_DEMO_REVIEW_POLL_MS` | Retired with issue harness; may still exist on GitHub until operator cleanup |
| `DCF_DEMO_PROVIDER` | No longer synced to GitHub environments; still read by `src/demo/provider.ts` for local/stub tests (`stub` default) |
| `DCF_DEMO_WRITER_MODEL`, `DCF_DEMO_REVIEWER_MODEL`, `DCF_DEMO_MODEL` | Vertex smoke + writer library; synced via deploy/runtime (see Vertex table) |
| `ANTHROPIC_API_KEY` / `OPENAI_API_KEY` | Not used by remaining factory Actions workflows unless reintroduced for F4 |

---

## 7. Checklist: first-time machine

1. Install direnv + OpenTofu + Node.
2. `cp .env.example .env` and replace placeholders (keep optional secrets empty unless seeding/rotating).
3. `direnv allow`
4. `cd infra && tofu apply` (browser confirmations for GitHub App create/install when memory files are absent).
5. `npm test` (no cloud tokens required).

---

## Maintenance

When you add a variable:

1. Add a **Who / Where / How** block in the right section.
2. Update live-host status if you sync CF or Actions.
3. Bump **Last reviewed**.
4. Keep `.env.example` and README Setup in sync.
