import { spawnSync } from "node:child_process"
import { createSign, randomBytes } from "node:crypto"
import { chmodSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { secretWrite } from "./put-worker-secret.ts"

const infraDir = fileURLToPath(new URL("..", import.meta.url))
const repoRoot = fileURLToPath(new URL("../..", import.meta.url))
const memoryDir = join(infraDir, ".memory")
const manifestPath = join(infraDir, "app-manifest.json")
const callbackHost = "127.0.0.1"
const callbackPort = 17341

export function githubAppStep(appId: string, installed: boolean): "create" | "install" | "skip" {
  if (appId === "") return "create"
  if (!installed) return "install"
  return "skip"
}

export function installationIsFactory(
  repositoryNames: readonly string[],
  factoryRepository: string,
): boolean {
  return repositoryNames.includes(factoryRepository)
}

export function saveCreatedApp(dir: string, id: string, pem: string): void {
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, "github_app_id"), id)
  const pemPath = join(dir, "github_app_private_key.pem")
  writeFileSync(pemPath, pem, { mode: 0o600 })
  chmodSync(pemPath, 0o600)
}

export function savedPrivateKey(dir: string): string {
  const path = join(dir, "github_app_private_key.pem")
  return existsSync(path) ? readFileSync(path, "utf8") : ""
}

export function privateKeyForInstall(fromEnv: string, saved: string): string {
  if (fromEnv !== "") return fromEnv
  return saved
}

export function recordFactoryInstall(dir: string): void {
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, "github_app_installed"), "ok")
  const path = join(dir, "github_app_private_key.pem")
  if (existsSync(path)) rmSync(path)
}

export function appendRepositoryPage(
  names: readonly string[],
  pageNames: readonly string[],
  link: string | null,
): { names: string[]; next: string | null } {
  return { names: [...names, ...pageNames], next: nextPageUrl(link) }
}

function nextPageUrl(linkHeader: string | null): string | null {
  if (linkHeader === null || linkHeader === "") return null
  for (const part of linkHeader.split(",")) {
    if (!part.includes('rel="next"')) continue
    const match = /<([^>]+)>/.exec(part)
    if (match?.[1]) return match[1]
  }
  return null
}

function readAppId(dir: string): string {
  const path = join(dir, "github_app_id")
  return existsSync(path) ? readFileSync(path, "utf8").trim() : ""
}

type CallbackServer = {
  setPage: (html: string) => void
  waitForCallback: () => Promise<URLSearchParams>
  close: () => Promise<void>
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
}

function registrationPage(
  githubOwner: string,
  manifest: Record<string, unknown>,
  state: string,
): string {
  const action = `https://github.com/organizations/${encodeURIComponent(githubOwner)}/settings/apps/new?state=${encodeURIComponent(state)}`
  const json = JSON.stringify(manifest).replaceAll("<", "\\u003c")
  return `<!doctype html>
<meta charset="utf-8">
<title>Create the GitHub App</title>
<form action="${escapeHtml(action)}" method="post">
  <input type="hidden" name="manifest" id="manifest">
</form>
<script>
  document.getElementById("manifest").value = JSON.stringify(${json})
  document.forms[0].submit()
</script>`
}

function openBrowser(url: string): void {
  const command = process.platform === "darwin" ? "open" : "xdg-open"
  const opened = spawnSync(command, [url], { stdio: "ignore" })
  if (opened.status !== 0) process.stderr.write(`Open ${url}\n`)
}

function putWorkerSecret(name: string, value: string): void {
  const write = secretWrite(name, value)
  if (write === null) throw new Error(`refusing to put an empty ${name}`)
  const tfVar = name.toLowerCase()
  const result = spawnSync(
    process.execPath,
    ["--experimental-strip-types", "infra/scripts/put-worker-secret.ts", name, tfVar],
    {
      cwd: repoRoot,
      env: { ...process.env, [`TF_VAR_${tfVar}`]: value },
      stdio: "inherit",
    },
  )
  if (result.status !== 0) throw new Error(`failed to put ${name}`)
}

function startCallbackServer(): Promise<CallbackServer> {
  let page = ""
  let queued: URLSearchParams | null = null
  let pending: ((params: URLSearchParams) => void) | null = null
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", `http://${callbackHost}:${callbackPort}`)
    if (url.pathname === "/callback") {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
      response.end("<p>Return to the terminal. You can close this tab.</p>")
      if (pending) {
        const resolve = pending
        pending = null
        resolve(url.searchParams)
      } else {
        queued = url.searchParams
      }
      return
    }
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" })
    response.end(page)
  })
  return new Promise((resolve, reject) => {
    server.once("error", reject)
    server.listen(callbackPort, callbackHost, () => {
      resolve({
        setPage(html: string) {
          page = html
        },
        waitForCallback() {
          if (queued) {
            const params = queued
            queued = null
            return Promise.resolve(params)
          }
          return new Promise((resolveWait) => {
            pending = resolveWait
          })
        },
        close() {
          return new Promise((resolveClose, rejectClose) => {
            server.close((error) => (error ? rejectClose(error) : resolveClose()))
            server.closeAllConnections()
          })
        },
      })
    })
  })
}

function readConvertedApp(body: string): { id: string; pem: string } {
  const parsed = JSON.parse(body) as Record<string, unknown>
  const id = parsed.id
  const pem = parsed.pem
  delete parsed.pem
  delete parsed.webhook_secret
  delete parsed.client_secret
  if (typeof id !== "number" || typeof pem !== "string" || pem === "") {
    throw new Error("manifest exchange did not return an app id and private key")
  }
  return { id: String(id), pem }
}

async function exchangeManifest(code: string): Promise<{ id: string; pem: string }> {
  const response = await fetch(
    `https://api.github.com/app-manifests/${encodeURIComponent(code)}/conversions`,
    {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        "User-Agent": "dark-code-factory",
        "X-GitHub-Api-Version": "2022-11-28",
      },
    },
  )
  const body = await response.text()
  if (!response.ok) throw new Error(`manifest exchange returned ${response.status}`)
  return readConvertedApp(body)
}

function appJwt(appId: string, pem: string): string {
  const now = Math.floor(Date.now() / 1000)
  const header = Buffer.from(JSON.stringify({ alg: "RS256", typ: "JWT" })).toString("base64url")
  const payload = Buffer.from(
    JSON.stringify({ iat: now - 60, exp: now + 480, iss: appId }),
  ).toString("base64url")
  const unsigned = `${header}.${payload}`
  const signer = createSign("RSA-SHA256")
  signer.update(unsigned)
  signer.end()
  return `${unsigned}.${signer.sign(pem).toString("base64url")}`
}

async function githubFetch(
  method: string,
  url: string,
  token: string,
): Promise<{ ok: boolean; status: number; body: string; link: string | null }> {
  const response = await fetch(url, {
    method,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "User-Agent": "dark-code-factory",
      "X-GitHub-Api-Version": "2022-11-28",
    },
  })
  return {
    ok: response.ok,
    status: response.status,
    body: await response.text(),
    link: response.headers.get("link"),
  }
}

async function githubJson<T>(method: string, url: string, token: string): Promise<T> {
  const response = await githubFetch(method, url, token)
  if (!response.ok) {
    throw new Error(`GitHub ${method} ${new URL(url).pathname} returned ${response.status}`)
  }
  return JSON.parse(response.body) as T
}

async function appSlug(appId: string, pem: string): Promise<string> {
  const app = await githubJson<{ slug: string }>(
    "GET",
    "https://api.github.com/app",
    appJwt(appId, pem),
  )
  if (app.slug === "") throw new Error("GitHub App slug was empty")
  return app.slug
}

async function listInstallationRepositoryNames(appId: string, pem: string): Promise<string[]> {
  const jwt = appJwt(appId, pem)
  // ponytail: one page of 100 installations. Upgrade by following Link rel="next".
  const installations = await githubJson<Array<{ id: number }>>(
    "GET",
    "https://api.github.com/app/installations?per_page=100",
    jwt,
  )
  let names: string[] = []
  for (const installation of installations) {
    const access = await githubJson<{ token: string }>(
      "POST",
      `https://api.github.com/app/installations/${installation.id}/access_tokens`,
      jwt,
    )
    const seen = new Set<string>()
    let url: string | null = "https://api.github.com/installation/repositories?per_page=100"
    while (url !== null && !seen.has(url)) {
      seen.add(url)
      const response = await githubFetch("GET", url, access.token)
      if (!response.ok) {
        throw new Error(`GitHub GET ${new URL(url).pathname} returned ${response.status}`)
      }
      const page = JSON.parse(response.body) as { repositories: Array<{ full_name: string }> }
      const merged = appendRepositoryPage(
        names,
        page.repositories.map((repository) => repository.full_name),
        response.link,
      )
      names = merged.names
      url = merged.next
      if (url !== null && !url.startsWith("https://api.github.com/")) {
        throw new Error("GitHub next page is not on api.github.com")
      }
    }
  }
  return names
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function createFromManifest(
  server: CallbackServer,
  githubOwner: string,
  factoryRepository: string,
): Promise<{ id: string; pem: string }> {
  const manifest = JSON.parse(readFileSync(manifestPath, "utf8")) as Record<string, unknown>
  const origin = `http://${callbackHost}:${callbackPort}`
  manifest.url = "https://github.com/" + factoryRepository
  manifest.redirect_url = `${origin}/callback`
  manifest.setup_url = `${origin}/callback`
  manifest.setup_on_update = true
  const state = randomBytes(16).toString("hex")
  server.setPage(registrationPage(githubOwner, manifest, state))
  const createUrl = `${origin}/`
  process.stderr.write(`Opening ${createUrl}\n`)
  openBrowser(createUrl)
  process.stderr.write("Waiting for the GitHub App creation confirmation\n")
  const params = await server.waitForCallback()
  const code = params.get("code")
  if (params.get("state") !== state || code === null || code === "") {
    throw new Error("GitHub manifest callback was missing the code")
  }
  const created = await exchangeManifest(code)
  saveCreatedApp(memoryDir, created.id, created.pem)
  putWorkerSecret("GITHUB_APP_PRIVATE_KEY", created.pem)
  putWorkerSecret("GITHUB_APP_ID", created.id)
  return created
}

async function confirmFactoryInstall(
  server: CallbackServer,
  appId: string,
  pem: string,
  githubOwner: string,
  factoryRepository: string,
): Promise<void> {
  const slug = await appSlug(appId, pem)
  const installUrl = `https://github.com/organizations/${encodeURIComponent(githubOwner)}/settings/apps/${encodeURIComponent(slug)}/installations`
  server.setPage(
    `<!doctype html><meta charset="utf-8"><p><a href="${escapeHtml(installUrl)}">Install the GitHub App on ${escapeHtml(githubOwner)}</a></p>`,
  )
  process.stderr.write(`Opening ${installUrl}\n`)
  openBrowser(installUrl)
  process.stderr.write(
    `Waiting for the factory repository installation. If GitHub does not return, open http://${callbackHost}:${callbackPort}/callback\n`,
  )
  await server.waitForCallback()
  let names: string[] = []
  for (let attempt = 0; attempt < 3; attempt++) {
    names = await listInstallationRepositoryNames(appId, pem)
    if (installationIsFactory(names, factoryRepository)) break
    if (attempt < 2) await delay(1000)
  }
  if (!installationIsFactory(names, factoryRepository)) {
    throw new Error(`installation does not include ${factoryRepository}`)
  }
  recordFactoryInstall(memoryDir)
}

async function main(): Promise<void> {
  const appIdOnDisk = readAppId(memoryDir)
  const step = githubAppStep(appIdOnDisk, existsSync(join(memoryDir, "github_app_installed")))
  if (step === "skip") return

  const githubOwner = process.env.TF_VAR_github_owner ?? ""
  const factoryRepository = process.env.TF_VAR_factory_repository ?? ""
  if (githubOwner === "" || factoryRepository === "") {
    throw new Error("TF_VAR_github_owner and TF_VAR_factory_repository are required")
  }

  let id = appIdOnDisk
  let pem = ""
  if (step === "install") {
    pem = privateKeyForInstall(
      process.env.TF_VAR_github_app_private_key ?? "",
      savedPrivateKey(memoryDir),
    )
    if (pem === "") {
      throw new Error(
        "the saved GitHub App private key is missing; set TF_VAR_github_app_private_key to confirm the installation",
      )
    }
  }
  const server = await startCallbackServer()
  try {
    if (step === "create") {
      const created = await createFromManifest(server, githubOwner, factoryRepository)
      id = created.id
      pem = created.pem
      created.pem = ""
    } else if (step !== "install") {
      const unreachable: never = step
      throw new Error(unreachable)
    }
    await confirmFactoryInstall(server, id, pem, githubOwner, factoryRepository)
  } finally {
    pem = ""
    await server.close()
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  try {
    await main()
  } catch (error) {
    const message = error instanceof Error ? error.message : "GitHub App setup failed"
    process.stderr.write(`${message}\n`)
    process.exitCode = 1
  }
}
