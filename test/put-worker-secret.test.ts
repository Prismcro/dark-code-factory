import assert from "node:assert/strict"
import { spawnSync } from "node:child_process"
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, it } from "node:test"
import { fileURLToPath } from "node:url"
import { secretWrite } from "../infra/scripts/put-worker-secret.ts"

const repoRoot = fileURLToPath(new URL("..", import.meta.url))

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

it("does not declare a destroyable Worker secret", () => {
  const secretsTf = readFileSync(new URL("../infra/secrets.tf", import.meta.url), "utf8")
  assert.equal(secretsTf.includes("cloudflare_worker_secret"), false)
  assert.equal(secretsTf.includes("when = destroy"), false)
  assert.equal(secretsTf.includes("claude_api_key.sha"), true)
  assert.equal(secretsTf.includes("shopup_token.sha"), true)
  assert.equal(secretsTf.includes("github_app_private_key.sha"), true)
})

it("fails before writing checksums when an operator token is missing", () => {
  assertApplyRefused({})
  assertApplyRefused({ cloudflare: "present" })
  assertApplyRefused({ supabase: "present" })
})

function assertApplyRefused(present: { cloudflare?: string; supabase?: string }): void {
  const staged = stageRootModule()
  try {
    const result = applyStaged(staged.moduleDir, present)
    const output = `${result.stdout ?? ""}\n${result.stderr ?? ""}`
    assert.notEqual(result.status, 0, "apply succeeded without both operator tokens")
    assert.equal(output.includes("CLOUDFLARE_API_TOKEN"), true, output)
    assert.equal(output.includes("SUPABASE_ACCESS_TOKEN"), true, output)
    assert.equal(existsSync(join(staged.moduleDir, ".memory", "claude_api_key.sha")), false)
    assert.equal(existsSync(join(staged.moduleDir, ".memory", "shopup_token.sha")), false)
    assert.equal(existsSync(join(staged.moduleDir, ".memory", "github_app_private_key.sha")), false)
    assert.equal(existsSync(join(staged.moduleDir, "terraform.tfstate")), false)
  } finally {
    rmSync(staged.root, { recursive: true, force: true })
  }
}

function stageRootModule(): { root: string; moduleDir: string } {
  const root = mkdtempSync(join(tmpdir(), "dcf-tokens-"))
  const moduleDir = join(root, "infra")
  mkdirSync(join(moduleDir, "modules", "checksum"), { recursive: true })
  mkdirSync(join(moduleDir, "scripts"), { recursive: true })
  for (const file of ["versions.tf", "variables.tf", "secrets.tf", "supabase.tf", "github.tf"]) {
    cpSync(join(repoRoot, "infra", file), join(moduleDir, file))
  }
  cpSync(
    join(repoRoot, "infra/modules/checksum/main.tf"),
    join(moduleDir, "modules/checksum/main.tf"),
  )
  cpSync(
    join(repoRoot, "infra/scripts/put-worker-secret.ts"),
    join(moduleDir, "scripts/put-worker-secret.ts"),
  )
  const providers = join(repoRoot, "infra/.terraform/providers")
  const modulesJson = join(repoRoot, "infra/.terraform/modules/modules.json")
  const lock = join(repoRoot, "infra/.terraform.lock.hcl")
  if (existsSync(providers) && existsSync(modulesJson) && existsSync(lock)) {
    cpSync(lock, join(moduleDir, ".terraform.lock.hcl"))
    mkdirSync(join(moduleDir, ".terraform", "modules"), { recursive: true })
    cpSync(modulesJson, join(moduleDir, ".terraform/modules/modules.json"))
    symlinkSync(providers, join(moduleDir, ".terraform/providers"))
    return { root, moduleDir }
  }
  const init = spawnSync(
    "tofu",
    ["-chdir=" + moduleDir, "init", "-backend=false", "-input=false", "-no-color"],
    { cwd: repoRoot, env: process.env, encoding: "utf8" },
  )
  if (init.status !== 0) {
    throw new Error(`${init.stdout ?? ""}\n${init.stderr ?? ""}`)
  }
  return { root, moduleDir }
}

function applyStaged(
  moduleDir: string,
  present: { cloudflare?: string; supabase?: string },
) {
  const env: NodeJS.ProcessEnv = { ...process.env }
  delete env.CLOUDFLARE_API_TOKEN
  delete env.SUPABASE_ACCESS_TOKEN
  delete env.TF_VAR_claude_api_key
  delete env.TF_VAR_shopup_token
  delete env.TF_VAR_github_app_private_key
  if (present.cloudflare !== undefined) env.CLOUDFLARE_API_TOKEN = present.cloudflare
  if (present.supabase !== undefined) env.SUPABASE_ACCESS_TOKEN = present.supabase
  env.TF_VAR_cloudflare_account_id = "00000000000000000000000000000000"
  env.TF_VAR_region = "us-east-1"
  env.TF_VAR_supabase_organization_id = "test-org"
  env.TF_VAR_github_owner = "acme"
  env.TF_VAR_factory_repository = "acme/widget"
  env.TF_IN_AUTOMATION = "1"
  return spawnSync(
    "tofu",
    ["-chdir=" + moduleDir, "apply", "-input=false", "-auto-approve", "-lock=false", "-no-color"],
    { cwd: repoRoot, env, encoding: "utf8" },
  )
}
