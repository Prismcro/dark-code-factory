# Bootstrap

Date: 2026-10-31

Status: approved

Parent: [2026-10-25-dcf-control-plane-design.md](2026-10-25-dcf-control-plane-design.md) (approved). Drawings: [docs/ARCHITECTURE.md](../../ARCHITECTURE.md) sheets 02, 16, and 17. If this file and the parent disagree, the parent wins, except the two amendments below. Those amendments are decisions made for this seam.

**Amendment.** The long-lived factory secrets are Cloudflare Worker secrets. The Claude key is not a GitHub Actions repository secret. GitHub Actions stores none of them.

**Amendment.** Bootstrap is OpenTofu, not a dashboard click-through. The parent’s one-time manual setup of the Worker, the Supabase project, and the secret paste is this module.

## Intent

Create the factory’s Cloudflare Worker, its Supabase project, and its Worker secrets by running OpenTofu again. A second run with the same state and no new secret values changes nothing live. Passing a new value for one secret updates that secret and leaves the others alone.

This seam prepares the accounts later seams call. It does not poll ShopUp, claim a ticket, or run a build.

## Goals

- Create one Cloudflare Worker and one Supabase project, and enable the `vector` extension in schema `extensions`.
- Create the GitHub App from a committed manifest and install it on the factory repository. Creation and installation are two browser confirmations. The module is finished only when that installation is the factory repository.
- Save the App private key, the ShopUp token, the Supabase service role key, the database password, and the Claude key as Worker secrets.
- Treat an empty secret input as “leave the current Worker secret.” Treat a non-empty input as “replace that Worker secret.”
- Keep a later run idempotent when the OpenTofu state and the checksum memory from the previous run are still present.

## Non-goals

- The Worker’s cron, claim loop, credentials endpoint, and merge behavior. The Worker in this seam only exists so secrets have a script to bind to.
- Supabase tables for tickets, runs, lessons, and projects. Later seams add those. This seam enables `vector` and stops.
- Installing the App on target repositories, registry sync, and rulesets.
- Handing the Claude key to a build job. A later seam does that. This seam only stores the key.
- A GitHub Actions secret, variable, or environment for any factory secret.

## Anti-goals

- A second apply that deletes, empties, or rotates a Worker secret because its variable was left empty.
- A `cloudflare_worker_secret` resource, or any resource whose destroy path calls the Cloudflare secret delete API, for a secret the operator types. Removing that resource from config deletes the live secret.
- A committed secret, a secret in a GitHub Actions setting, or a secret printed in a plan.
- A second GitHub App on a re-run that already has an App id in memory.

## Constraints

- OpenTofu applies this module. The Cloudflare provider is at least 5.8.3, so a Worker script upload leaves secret bindings it does not mention in place.
- The Cloudflare API token and the Supabase access token are required on every run. They authenticate the tool. They are not Worker secrets. Without them the run fails before it changes anything.
- GitHub mints the App private key only after the creation confirmation. A second confirmation installs the App. The module is not done until the installation is the factory repository. A retry that already has an App id does not create another App. Anthropic issues the Claude key. ShopUp issues the ShopUp token. The module places those values. It does not create them.
- The spend limit stays on the Anthropic key.
- The App’s permissions are contents write, pull requests write, metadata read, and actions write. It has no webhook. Actions write is only for dispatching this factory repository. The installation starts on the factory repository alone.
- The App private key never goes to GitHub Actions. The build job’s later read of the Claude key is a Worker handoff, specified by the parent’s credentials seam, not by this module.
- The factory owner and the factory repository are inputs. This module does not hard-code them.

## Approaches

Three ways to keep an empty secret from clearing Cloudflare were considered.

**TypeScript reconciler.** It looks up resources by name and skips blank secrets. It matches the rule without a state file. It was set aside because this factory’s infrastructure is OpenTofu.

**OpenTofu `cloudflare_worker_secret` with an empty default.** An empty variable removes the resource or replaces it with an empty value. OpenTofu then deletes the live secret. `ignore_changes` would keep the old value and would also ignore a new one. `count = 0` destroys it.

**OpenTofu with checksum memory.** A gitignored checksum remembers the last value that was written. An empty variable keeps that checksum, so the plan does not write. A new value changes the checksum and runs one Cloudflare secret PUT. There is no delete path.

**Chosen: OpenTofu with checksum memory.** It is OpenTofu, and an empty input does not delete.

## What the module creates

One OpenTofu root at `infra/`.

| Piece | Created as | Name |
| --- | --- | --- |
| Worker | Worker script with no route and no cron. Every request gets an empty 404. | `dark-code-factory` |
| Supabase project | Project in the operator’s organization. Instance size `micro`. | `dark-code-factory` |
| Extension | `create extension if not exists vector with schema extensions` | |
| GitHub App | Manifest flow, then install on the factory repository | `dark-code-factory` |

The region, the Cloudflare account id, the Supabase organization slug, the GitHub owner, and the factory `owner/name` are required variables with no defaults.

The database password is `random_password`. OpenTofu state holds it so a later apply does not rotate it. The same value is written to the Worker secret `SUPABASE_DB_PASSWORD` when the checksum of that password changes.

The service role key comes from the Supabase `supabase_apikeys` data source. It is written to `SUPABASE_SERVICE_ROLE_KEY` when its checksum changes. Enable legacy API keys if that data source is empty without them.

`SUPABASE_URL` is the project URL. It is not a secret. It is a Worker variable.

`GITHUB_APP_ID` is the id returned by the manifest exchange. It is a Worker secret, written when the id changes. The id is not a key. It may sit in OpenTofu state.

## Secrets the operator can pass

Each variable defaults to an empty string and is sensitive. The operator sets `TF_VAR_<name>`.

| Variable | Worker secret | Empty | Non-empty |
| --- | --- | --- | --- |
| `claude_api_key` | `CLAUDE_API_KEY` | Leave the current secret | PUT this value |
| `shopup_token` | `SHOPUP_TOKEN` | Leave the current secret | PUT this value |
| `github_app_private_key` | `GITHUB_APP_PRIVATE_KEY` | Leave the current secret | PUT this value |

**Call:** the checksum of each of these is a gitignored file under `infra/.memory/`. The local value is `sha256` of the variable when the variable is non-empty, and the previous file contents when it is empty. A write runs only when that checksum changes. The PUT is the Cloudflare secret update API. The command reads the value from the inherited `TF_VAR_<name>` environment. The value is not an OpenTofu argument, so state stores the checksum and not the text.

The first apply may omit any of them. Omission does not create that secret. A later apply may set one and leave the others empty.

A repeated apply with the same values, or with them empty after they have been written, plans no Cloudflare secret change.

## GitHub App

`infra/app-manifest.json` is committed. It sets the permissions in Constraints, `public` false, and no webhook URL. The homepage URL is the factory repository.

**Call:** a script under `infra/`, invoked by `local-exec`, uses two gitignored memory files. `github_app_id` is written when the creation confirmation returns. `github_app_installed` is written only when the installation is the factory repository.

- No App id: serve the manifest flow on localhost, open the browser, exchange the code, write the App id, PUT the private key to `GITHUB_APP_PRIVATE_KEY`, and discard the PEM and the webhook secret. Then continue to install.
- App id present, install file absent: do not create an App. Open the install confirmation and wait until the installation is the factory repository. Any other installation is not success.
- Both files present: do not open a browser.

If the id file exists and the operator passes `github_app_private_key`, that path is the secret update above. It does not create a second App.

## State

OpenTofu state is a local file next to the module. `infra/.memory/`, `*.tfstate`, `*.tfstate.*`, and `*.tfvars` are gitignored.

A second machine, or a deleted state file, is not a no-op. OpenTofu can create a second Supabase project and a second Worker. The checksum files have the same ceiling: without them, an empty secret variable is not “keep the previous one,” because there is no previous checksum. The operator keeps both.

The state file holds the database password and the App id. It does not hold the Claude key, the ShopUp token, or the App private key.

## Left to the builder

- The current Cloudflare provider resource name for publishing a Worker script, pinned to a release at least 5.8.3.
- The Supabase provider release that still exposes `supabase_apikeys`, and whether legacy API keys must be turned on for that source.
- The SQL client used for `create extension if not exists vector`.
- The exact manifest-flow script, as long as a missing App id creates the App once, a missing install file only installs, success is the factory repository, and the PEM is discarded.

## Test bar

`tofu test` covers the checksum rule with a fixture file already on disk: an empty variable keeps that checksum, a new value replaces it with the sha256 of the new value, and a repeated value keeps it. The module under test has no `cloudflare_worker_secret` resource and no destroy-time provisioner. A plan of the Worker and the Supabase project with empty secret variables, and with state from a previous apply, shows no secret replacement.
