import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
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

it("does not declare a destroyable Worker secret", () => {
  const secretsTf = readFileSync(new URL("../infra/secrets.tf", import.meta.url), "utf8")
  assert.equal(secretsTf.includes("cloudflare_worker_secret"), false)
  assert.equal(secretsTf.includes("when = destroy"), false)
  assert.equal(secretsTf.includes("claude_api_key.sha"), true)
  assert.equal(secretsTf.includes("shopup_token.sha"), true)
  assert.equal(secretsTf.includes("github_app_private_key.sha"), true)
})
