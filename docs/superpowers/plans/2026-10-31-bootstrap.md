# Bootstrap Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Implementation status (2026-11-15):** complete — Tasks 1–6 shipped on `feature/dcf-control-plane`; live `tofu apply` succeeded (Worker, Supabase+vector, App install, secrets). Plan checkboxes below were not backfilled.

**Goal:** Create the factory Worker, the Supabase project, and the Worker secrets with OpenTofu, so a later apply with empty secret inputs changes nothing live.

**Architecture:** A checksum module turns an empty value into the previous checksum and a new value into its sha256. OpenTofu stores that checksum in a gitignored file and runs a PUT only when it changes. The Worker script upload does not declare those secrets. The GitHub App script creates the App once, then installs it on the factory repository, and a retry does not create a second App.

**Tech Stack:** OpenTofu `>= 1.8`, Cloudflare provider `>= 5.8.3`, Supabase provider, `hashicorp/random`, `hashicorp/local`. TypeScript on Node `>= 22`, tested with `node --experimental-strip-types --test`. No new dependency.

**Spec:** `docs/superpowers/specs/2026-10-31-bootstrap-design.md`

## Global Constraints

- OpenTofu applies `infra/`. The Cloudflare provider is at least 5.8.3.
- `CLOUDFLARE_API_TOKEN` and `SUPABASE_ACCESS_TOKEN` are required on every run. They are not Worker secrets. A run without them fails before it changes anything.
- Operator secrets default to an empty string: `claude_api_key`, `shopup_token`, `github_app_private_key`. The operator sets `TF_VAR_<name>`. An empty value leaves the current Worker secret. A non-empty value PUTs that secret.
- The module has no `cloudflare_worker_secret` resource and no destroy-time provisioner.
- The Worker, the Supabase project, and the GitHub App are named `dark-code-factory`. The Supabase instance size is `micro`.
- Required inputs with no defaults: `region`, `cloudflare_account_id`, `supabase_organization_id`, `github_owner`, `factory_repository`.
- The App permissions are contents write, pull requests write, metadata read, and actions write. It has no webhook. The install finishes only when it includes `factory_repository`.
- State is local. `infra/.memory/`, `*.tfstate`, `*.tfstate.*`, `*.tfvars`, and `.terraform/` are gitignored. State holds the database password and the App id. It does not hold the Claude key, the ShopUp token, or the App private key.
- The Worker in this plan returns an empty 404. It has no route and no cron.

## Review Focus

- An empty `TF_VAR_claude_api_key` after a checksum exists must not send PUT or DELETE. Pinned in Task 2.
- A PUT for `CLAUDE_API_KEY` must not include `SHOPUP_TOKEN` or `GITHUB_APP_PRIVATE_KEY`. Pinned in Task 2.
- An App id with no install file must choose install, never create. Pinned in Task 6.
- An installation that does not list the factory repository must not count as installed. Pinned in Task 6.
- The Worker upload must not declare a `secret_text` binding, and it must keep existing secret bindings. Pinned in Task 4.

## File structure

- `infra/modules/checksum/main.tf` — empty value keeps `previous`; any other value becomes `sha256`.
- `infra/modules/checksum/checksum.tftest.hcl` — the three checksum assertions.
- `infra/modules/checksum/testdata/previous-checksum.txt` — the fixture checksum `already-written`.
- `infra/scripts/put-worker-secret.ts` — `secretWrite` and the CLI that PUTs one secret.
- `infra/scripts/github-app.ts` — `githubAppStep` and `installationIsFactory`.
- `infra/worker.js` — the 404 Worker.
- `infra/versions.tf`, `infra/variables.tf`, `infra/worker.tf`, `infra/secrets.tf`, `infra/supabase.tf`, `infra/github.tf` — the root module.
- `infra/vector.sql` — `create extension if not exists vector with schema extensions;`
- `infra/app-manifest.json` — the committed manifest.
- `test/put-worker-secret.test.ts`, `test/github-app.test.ts`, `test/worker.test.ts` — Node tests.
- `.gitignore` — state, memory, and tfvars.

---

### Task 1: Keep a checksum when the value is empty

**Files:**
- Create: `infra/modules/checksum/main.tf`
- Create: `infra/modules/checksum/testdata/previous-checksum.txt`
- Create: `infra/modules/checksum/checksum.tftest.hcl`

**Interfaces:**
- Consumes: nothing
- Produces: module `infra/modules/checksum` with variables `value` (string, default `""`) and `previous` (string, default `""`), and output `checksum` (string). `checksum` is `previous` when `value` is `""`, otherwise `sha256(value)`.

- [ ] **Step 1: Write the failing test**

Create `infra/modules/checksum/testdata/previous-checksum.txt` containing exactly `already-written` and no newline. Create `infra/modules/checksum/checksum.tftest.hcl`:

```hcl
run "empty_keeps_fixture" {
  command = plan

  variables {
    value    = ""
    previous = file("${path.module}/testdata/previous-checksum.txt")
  }

  assert {
    condition     = output.checksum == "already-written"
    error_message = "an empty value must keep the fixture checksum"
  }
}

run "new_value_is_sha256" {
  command = plan

  variables {
    value    = "sk-new"
    previous = "already-written"
  }

  assert {
    condition     = output.checksum == sha256("sk-new")
    error_message = "a new value must become its sha256"
  }
}

run "repeat_keeps_sha256" {
  command = plan

  variables {
    value    = "sk-new"
    previous = sha256("sk-new")
  }

  assert {
    condition     = output.checksum == sha256("sk-new")
    error_message = "the same value must keep its checksum"
  }
}
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `tofu -chdir=infra/modules/checksum test`
Expected: FAIL because `main.tf` does not exist.

- [ ] **Step 3: Implement the checksum module**

`infra/modules/checksum/main.tf` exposes `value`, `previous`, and `checksum` as the Interfaces block specifies.

- [ ] **Step 4: Run the test to verify it passes**

Run: `tofu -chdir=infra/modules/checksum test`
Expected: PASS, 3 passed.

- [ ] **Step 5: Commit**

```bash
git add infra/modules/checksum/main.tf infra/modules/checksum/testdata/previous-checksum.txt infra/modules/checksum/checksum.tftest.hcl
git commit -m "feat: keep a secret checksum when the value is empty"
```

---

### Task 2: PUT one Worker secret and skip an empty value

**Files:**
- Create: `infra/scripts/put-worker-secret.ts`
- Create: `test/put-worker-secret.test.ts`

**Interfaces:**
- Consumes: nothing
- Produces:
  - `secretWrite(name: string, value: string): { method: "PUT"; name: string; text: string; type: "secret_text" } | null`
  - `null` when `value` is `""`
  - CLI: `node --experimental-strip-types infra/scripts/put-worker-secret.ts <secret-name> <tf-var-name>`
  - The CLI reads the value from `process.env["TF_VAR_" + tfVarName]`, treats a missing env var as `""`, and calls `secretWrite`. `null` exits 0 and makes no request. A write PUTs `https://api.cloudflare.com/client/v4/accounts/${TF_VAR_cloudflare_account_id}/workers/scripts/dark-code-factory/secrets` with JSON `{ name, text, type: "secret_text" }` and header `Authorization: Bearer ${CLOUDFLARE_API_TOKEN}`. The CLI has no DELETE path.

- [ ] **Step 1: Write the failing test**

Create `test/put-worker-secret.test.ts`. Import `secretWrite` from `../infra/scripts/put-worker-secret.ts`.

```ts
import assert from "node:assert/strict"
import { describe, it } from "node:test"
import { secretWrite } from "../infra/scripts/put-worker-secret.ts"

describe("secretWrite", () => {
  it("makes no request when the value is empty", () => {
    assert.equal(secretWrite("CLAUDE_API_KEY", ""), null)
  })

  it("puts only the named secret", () => {
    const write = secretWrite("CLAUDE_API_KEY", "sk-new")
    assert.deepEqual(write, {
      method: "PUT",
      name: "CLAUDE_API_KEY",
      text: "sk-new",
      type: "secret_text",
    })
    assert.equal(JSON.stringify(write).includes("SHOPUP_TOKEN"), false)
    assert.equal(JSON.stringify(write).includes("GITHUB_APP_PRIVATE_KEY"), false)
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --experimental-strip-types --test test/put-worker-secret.test.ts`
Expected: FAIL because the module does not exist.

- [ ] **Step 3: Implement `secretWrite` and the CLI**

The CLI is the Interfaces block. `secretWrite` is the only place a method is chosen, and that method is `PUT`.

- [ ] **Step 4: Run the test to verify it passes**

Run: `node --experimental-strip-types --test test/put-worker-secret.test.ts`
Expected: PASS, 2 passed.

- [ ] **Step 5: Commit**

```bash
git add infra/scripts/put-worker-secret.ts test/put-worker-secret.test.ts
git commit -m "feat: put one Worker secret and skip an empty value"
```

---

### Task 3: Write a secret only when its checksum changes

**Files:**
- Create: `infra/versions.tf`
- Create: `infra/variables.tf`
- Create: `infra/secrets.tf`
- Modify: `.gitignore`

**Interfaces:**
- Consumes: checksum module from Task 1. `secretWrite` CLI from Task 2.
- Produces: root variables `claude_api_key`, `shopup_token`, and `github_app_private_key`, each `string`, `default = ""`, `sensitive = true`. For each, a checksum module whose `previous` is the gitignored file `infra/.memory/<variable>.sha` when that file exists and `""` otherwise, and a `local_file` that writes `checksum`. A `terraform_data` resource named after the variable has `triggers_replace = { checksum = <that checksum> }` and one `local-exec` provisioner: `node --experimental-strip-types infra/scripts/put-worker-secret.ts <WORKER_SECRET> <variable>`, with `working_dir` the repository root and `when` omitted so it runs on create and replace. The provisioner `environment` block is absent.

Worker secret names: `CLAUDE_API_KEY`, `SHOPUP_TOKEN`, `GITHUB_APP_PRIVATE_KEY`.

`versions.tf` requires OpenTofu `>= 1.8` and providers `cloudflare/cloudflare` `>= 5.8.3`, `supabase/supabase`, `hashicorp/random`, and `hashicorp/local`. The Cloudflare provider reads `CLOUDFLARE_API_TOKEN`. The Supabase provider reads `SUPABASE_ACCESS_TOKEN`.

`.gitignore` gains `infra/.memory/`, `*.tfstate`, `*.tfstate.*`, `*.tfvars`, and `**/.terraform/`.

- [ ] **Step 1: Write the failing test**

Add to `test/put-worker-secret.test.ts`:

```ts
it("does not declare a destroyable Worker secret", () => {
  const secretsTf = readFileSync(new URL("../infra/secrets.tf", import.meta.url), "utf8")
  assert.equal(secretsTf.includes("cloudflare_worker_secret"), false)
  assert.equal(secretsTf.includes("when = destroy"), false)
  assert.equal(secretsTf.includes("claude_api_key.sha"), true)
  assert.equal(secretsTf.includes("shopup_token.sha"), true)
  assert.equal(secretsTf.includes("github_app_private_key.sha"), true)
})
```

Import `readFileSync` from `node:fs`.

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --experimental-strip-types --test test/put-worker-secret.test.ts`
Expected: FAIL because `infra/secrets.tf` does not exist.

- [ ] **Step 3: Wire the three operator secrets**

Implement the Interfaces block. `fileexists` guards the previous checksum. Do not pass the secret value into any resource argument except the checksum module's `value` variable. That variable is sensitive, and the stored checksum is `sha256`, not the text.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `tofu -chdir=infra/modules/checksum test` and `node --experimental-strip-types --test test/put-worker-secret.test.ts`
Expected: PASS. Do not run `tofu test` in `infra/`; the root module has required variables and is not applied in this task.

- [ ] **Step 5: Commit**

```bash
git add infra/versions.tf infra/variables.tf infra/secrets.tf .gitignore test/put-worker-secret.test.ts
git commit -m "feat: write a Worker secret only when its checksum changes"
```

---

### Task 4: Publish a Worker that does not declare secrets

**Files:**
- Create: `infra/worker.js`
- Create: `infra/worker.tf`
- Create: `test/worker.test.ts`
- Modify: `infra/variables.tf`

**Interfaces:**
- Consumes: the Cloudflare provider block from Task 3.
- Produces: `cloudflare_workers_script.factory` with `account_id = var.cloudflare_account_id`, `script_name = "dark-code-factory"`, `main_module = "worker.js"`, `content_file = "${path.module}/worker.js"`, `content_sha256 = filesha256("${path.module}/worker.js")`, and `keep_bindings = ["secret_text"]`. `bindings` is omitted. Variable `cloudflare_account_id` is `string` with no default. `infra/worker.js` default-exports `{ fetch() { return new Response(null, { status: 404 }) } }`.

- [ ] **Step 1: Write the failing test**

Create `test/worker.test.ts`:

```ts
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { it } from "node:test"
import worker from "../infra/worker.js"

it("returns an empty 404", async () => {
  const response = await worker.fetch(new Request("https://factory.example/"))
  assert.equal(response.status, 404)
  assert.equal(await response.text(), "")
})

it("keeps secret bindings and does not declare one", () => {
  const workerTf = readFileSync(new URL("../infra/worker.tf", import.meta.url), "utf8")
  assert.equal(workerTf.includes('keep_bindings = ["secret_text"]'), true)
  assert.equal(workerTf.includes('type = "secret_text"'), false)
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --experimental-strip-types --test test/worker.test.ts`
Expected: FAIL because `infra/worker.js` does not exist.

- [ ] **Step 3: Add the Worker script and the OpenTofu resource**

Implement the Interfaces block. No route and no cron.

- [ ] **Step 4: Run the test to verify it passes**

Run: `node --experimental-strip-types --test test/worker.test.ts`
Expected: PASS, 2 passed.

- [ ] **Step 5: Commit**

```bash
git add infra/worker.js infra/worker.tf infra/variables.tf test/worker.test.ts
git commit -m "feat: publish a Worker that keeps existing secrets"
```

---

### Task 5: Create Supabase and enable vector

**Files:**
- Create: `infra/supabase.tf`
- Create: `infra/vector.sql`
- Modify: `infra/variables.tf`
- Modify: `infra/worker.tf`
- Modify: `infra/secrets.tf`

**Interfaces:**
- Consumes: checksum module and the PUT provisioner shape from Task 3. `cloudflare_workers_script.factory` from Task 4.
- Produces:
  - `random_password.database` with `length = 32` and no `keepers` block
  - `supabase_project.factory` with `organization_id = var.supabase_organization_id`, `name = "dark-code-factory"`, `region = var.region`, `instance_size = "micro"`, `database_password = random_password.database.result`
  - `var.region` and `var.supabase_organization_id`, both `string` with no default
  - `infra/vector.sql` containing exactly `create extension if not exists vector with schema extensions;`
  - A `terraform_data.vector` provisioner that applies that file to host `db.${supabase_project.factory.id}.supabase.co`, database `postgres`, user `postgres`, port `5432`, after the project exists. The password is `random_password.database.result`.
  - Checksum-gated PUTs for `SUPABASE_DB_PASSWORD` (the random password) and `SUPABASE_SERVICE_ROLE_KEY` (`data.supabase_apikeys.factory.service_role_key`). Enable legacy API keys on the project when that data source is empty without them.
  - A `plain_text` binding on the Worker named `SUPABASE_URL` whose text is the project API URL. This is the only binding. `keep_bindings = ["secret_text"]` stays.

- [ ] **Step 1: Write the failing test**

Add to `test/worker.test.ts`:

```ts
it("enables vector without rotating the database password", () => {
  const sql = readFileSync(new URL("../infra/vector.sql", import.meta.url), "utf8")
  const supabaseTf = readFileSync(new URL("../infra/supabase.tf", import.meta.url), "utf8")
  assert.equal(sql, "create extension if not exists vector with schema extensions;\n")
  assert.equal(supabaseTf.includes("random_password"), true)
  assert.equal(supabaseTf.includes("keepers"), false)
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --experimental-strip-types --test test/worker.test.ts`
Expected: FAIL because `infra/vector.sql` does not exist.

- [ ] **Step 3: Add the project, the extension, and the derived secrets**

Implement the Interfaces block. Use the Supabase provider's project API URL attribute for `SUPABASE_URL`. If `data.supabase_apikeys.factory.service_role_key` is empty unless legacy keys are on, set the project argument that enables them.

- [ ] **Step 4: Run the test to verify it passes**

Run: `node --experimental-strip-types --test test/worker.test.ts` and `tofu -chdir=infra/modules/checksum test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add infra/supabase.tf infra/vector.sql infra/variables.tf infra/worker.tf infra/secrets.tf test/worker.test.ts
git commit -m "feat: create the Supabase project and enable vector"
```

---

### Task 6: Create the GitHub App once and install it on the factory repository

**Files:**
- Create: `infra/scripts/github-app.ts`
- Create: `infra/app-manifest.json`
- Create: `infra/github.tf`
- Create: `test/github-app.test.ts`
- Modify: `infra/variables.tf`
- Modify: `infra/secrets.tf`

**Interfaces:**
- Consumes: the PUT CLI from Task 2. `var.factory_repository` added in this task, `string`, no default. `var.github_owner`, `string`, no default.
- Produces:
  - `githubAppStep(appId: string, installed: boolean): "create" | "install" | "skip"`
  - `installationIsFactory(repositoryNames: readonly string[], factoryRepository: string): boolean`, true only when `repositoryNames` contains `factoryRepository`
  - CLI behavior: no `infra/.memory/github_app_id` runs the manifest exchange, writes that file, PUTs `GITHUB_APP_PRIVATE_KEY` and `GITHUB_APP_ID` through `secretWrite`, discards the PEM and any webhook secret, then continues. The install URL targets the organization `var.github_owner`. Id present and no `infra/.memory/github_app_installed` does not exchange a manifest and does not PUT `GITHUB_APP_ID` again; it opens the install confirmation and writes the install file only when `installationIsFactory` is true for `var.factory_repository`. Both files present: exit 0 without listening. A false install check exits non-zero and leaves the install file absent.
  - `infra/app-manifest.json` name `dark-code-factory`, `public` false, permissions contents `write`, pull_requests `write`, metadata `read`, actions `write`, and no webhook URL. The CLI sets `url` to `https://github.com/` plus `factory_repository` and sets `redirect_url` to the localhost callback before the exchange.
  - `terraform_data.github_app` runs the CLI on create. `triggers_replace` is the App id file contents when that file exists, so a later apply does not replace it.

- [ ] **Step 1: Write the failing test**

Create `test/github-app.test.ts`:

```ts
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import { describe, it } from "node:test"
import { githubAppStep, installationIsFactory } from "../infra/scripts/github-app.ts"

describe("githubAppStep", () => {
  it("creates only when there is no app id", () => {
    assert.equal(githubAppStep("", false), "create")
  })

  it("installs the existing app instead of creating another", () => {
    assert.equal(githubAppStep("123", false), "install")
  })

  it("skips when the factory install is recorded", () => {
    assert.equal(githubAppStep("123", true), "skip")
  })
})

describe("installationIsFactory", () => {
  it("rejects an installation that does not list the factory repository", () => {
    assert.equal(installationIsFactory(["acme/other"], "acme/widget"), false)
  })

  it("accepts the factory repository", () => {
    assert.equal(installationIsFactory(["acme/other", "acme/widget"], "acme/widget"), true)
  })
})

it("commits the app permissions and no webhook", () => {
  const manifest = JSON.parse(readFileSync(new URL("../infra/app-manifest.json", import.meta.url), "utf8"))
  assert.equal(manifest.public, false)
  assert.deepEqual(manifest.default_permissions, {
    contents: "write",
    pull_requests: "write",
    metadata: "read",
    actions: "write",
  })
  assert.equal(JSON.stringify(manifest).includes("webhook"), false)
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --experimental-strip-types --test test/github-app.test.ts`
Expected: FAIL because the module does not exist.

- [ ] **Step 3: Implement the step functions, the manifest, and the CLI**

Implement the Interfaces block. The manifest exchange is `POST https://api.github.com/app-manifests/{code}/conversions`. The install check lists the App's installation repositories and passes their full names to `installationIsFactory`.

- [ ] **Step 4: Run the test to verify it passes**

Run: `node --experimental-strip-types --test test/github-app.test.ts` and `tofu -chdir=infra/modules/checksum test`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add infra/scripts/github-app.ts infra/app-manifest.json infra/github.tf infra/variables.tf infra/secrets.tf test/github-app.test.ts
git commit -m "feat: create the GitHub App once and install it on the factory repository"
```
