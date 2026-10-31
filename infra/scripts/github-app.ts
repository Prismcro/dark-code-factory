import { spawnSync } from "node:child_process"
import { createSign, randomBytes } from "node:crypto"
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { join } from "node:path"
import { fileURLToPath, pathToFileURL } from "node:url"
import { secretWrite } from "./put-worker-secret.ts"

const infraDir = fileURLToPath(new URL("..", import.meta.url))
const repoRoot = fileURLToPath(new URL("../..", import.meta.url))
const memoryDir = join(infraDir, ".memory")
const idPath = join(memoryDir, "github_app_id")
const installedPath = join(memoryDir, "github_app_installed")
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

async function githubJson<T>(method: string, url: string, token: string): Promise<T> {
  const response = await fetch(url, {
    method,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "User-Agent": "dark-code-factory",
      "X-GitHub-Api-Version": "2022-11-28",
    },
  })
  const body = await response.text()
  if (!response.ok) {
    throw new Error(`GitHub ${method} ${new URL(url).pathname} returned ${response.status}`)
  }
  return JSON.parse(body) as T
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
  const installations = await githubJson<Array<{ id: number }>>(
    "GET",
    "https://api.github.com/app/installations?per_page=100",
    jwt,
  )
  const names: string[] = []
  for (const installation of installations) {
    const access = await githubJson<{ token: string }>(
      "POST",
      `https://api.github.com/app/installations/${installation.id}/access_tokens`,
      jwt,
    )
    // ponytail: one page of 100 repositories. Upgrade by following Link rel="next".
    const page = await githubJson<{ repositories: Array<{ full_name: string }> }>(
      "GET",
      "https://api.github.com/installation/repositories?per_page=100",
      access.token,
    )
    for (const repository of page.repositories) names.push(repository.full_name)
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
  mkdirSync(memoryDir, { recursive: true })
  writeFileSync(idPath, created.id)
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
  mkdirSync(memoryDir, { recursive: true })
  writeFileSync(installedPath, "ok")
}

async function main(): Promise<void> {
  const appIdOnDisk = existsSync(idPath) ? readFileSync(idPath, "utf8").trim() : ""
  const step = githubAppStep(appIdOnDisk, existsSync(installedPath))
  if (step === "skip") return

  const githubOwner = process.env.TF_VAR_github_owner ?? ""
  const factoryRepository = process.env.TF_VAR_factory_repository ?? ""
  if (githubOwner === "" || factoryRepository === "") {
    throw new Error("TF_VAR_github_owner and TF_VAR_factory_repository are required")
  }

  let id = appIdOnDisk
  let pem = step === "install" ? (process.env.TF_VAR_github_app_private_key ?? "") : ""
  if (step === "install" && pem === "") {
    throw new Error("TF_VAR_github_app_private_key is required to confirm the installation")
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
