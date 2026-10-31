import assert from "node:assert/strict"
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { describe, it } from "node:test"
import {
  appendRepositoryPage,
  githubAppStep,
  installationIsFactory,
  privateKeyForInstall,
  recordFactoryInstall,
  saveCreatedApp,
  savedPrivateKey,
} from "../infra/scripts/github-app.ts"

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

describe("appendRepositoryPage", () => {
  it("merges a page and follows the next link", () => {
    const header =
      '<https://api.github.com/installation/repositories?per_page=100&page=2>; rel="next", <https://api.github.com/installation/repositories?per_page=100&page=4>; rel="last"'
    const merged = appendRepositoryPage(["acme/other"], ["acme/widget"], header)
    assert.deepEqual(merged.names, ["acme/other", "acme/widget"])
    assert.equal(
      merged.next,
      "https://api.github.com/installation/repositories?per_page=100&page=2",
    )
  })

  it("stops when the page has no next link", () => {
    const merged = appendRepositoryPage(
      [],
      ["acme/widget"],
      '<https://api.github.com/installation/repositories?page=1>; rel="prev"',
    )
    assert.deepEqual(merged.names, ["acme/widget"])
    assert.equal(merged.next, null)
    assert.equal(appendRepositoryPage([], ["acme/widget"], null).next, null)
  })
})

it("keeps the private key beside the app id until the install is recorded", () => {
  const dir = mkdtempSync(join(tmpdir(), "dcf-app-"))
  try {
    saveCreatedApp(dir, "123", "-----BEGIN PRIVATE KEY-----\nsecret\n")
    assert.equal(readFileSync(join(dir, "github_app_id"), "utf8"), "123")
    const pemPath = join(dir, "github_app_private_key.pem")
    assert.equal(readFileSync(pemPath, "utf8"), "-----BEGIN PRIVATE KEY-----\nsecret\n")
    assert.equal(statSync(pemPath).mode & 0o777, 0o600)
    assert.equal(privateKeyForInstall("", savedPrivateKey(dir)).includes("secret"), true)
    assert.equal(privateKeyForInstall("from-env", savedPrivateKey(dir)), "from-env")
    recordFactoryInstall(dir)
    assert.equal(readFileSync(join(dir, "github_app_installed"), "utf8"), "ok")
    assert.equal(existsSync(pemPath), false)
    assert.equal(readFileSync(join(dir, "github_app_id"), "utf8"), "123")
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

it("installs the existing app after the worker exists", () => {
  const githubTf = readFileSync(new URL("../infra/github.tf", import.meta.url), "utf8")
  assert.match(githubTf, /cloudflare_workers_script\.factory/)
  assert.equal(githubTf.includes("triggers_replace"), false)
  assert.equal(githubTf.includes("github_app_id"), false)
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
