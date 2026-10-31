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
