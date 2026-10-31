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
