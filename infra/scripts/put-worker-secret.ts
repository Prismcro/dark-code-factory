import { pathToFileURL } from "node:url"

export function secretWrite(
  name: string,
  value: string,
): { method: "PUT"; name: string; text: string; type: "secret_text" } | null {
  if (value === "") {
    return null
  }
  return {
    method: "PUT",
    name,
    text: value,
    type: "secret_text",
  }
}

const putSecretRetries = 5

export async function putSecret(
  write: { method: "PUT"; name: string; text: string; type: "secret_text" },
  accountId: string,
  token: string,
  fetchImpl: typeof fetch = fetch,
  sleep: (ms: number) => Promise<void> = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
): Promise<number> {
  const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/scripts/dark-code-factory/secrets`
  // ponytail: Cloudflare rejects parallel Worker secret PUTs with 409/11024; retry with backoff.
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetchImpl(url, {
        method: write.method,
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ name: write.name, text: write.text, type: write.type }),
      })
      const body = await response.text()
      if (response.ok) return 0
      if (response.status === 409 && attempt < putSecretRetries) {
        await sleep(200 * 2 ** attempt)
        continue
      }
      process.stderr.write(`${response.status} ${response.statusText}\n${body}\n`)
      return 1
    } catch (error) {
      if (attempt < putSecretRetries) {
        await sleep(200 * 2 ** attempt)
        continue
      }
      throw error
    }
  }
}

function missing(name: string): void {
  process.stderr.write(`missing ${name}\n`)
}

async function main(): Promise<void> {
  const [, , secretName, tfVarName] = process.argv
  if (!secretName || !tfVarName) {
    if (!secretName) missing("secret name")
    if (!tfVarName) missing("tf var name")
    process.exitCode = 1
    return
  }

  const value = process.env["TF_VAR_" + tfVarName] ?? ""
  const write = secretWrite(secretName, value)
  if (write === null) {
    return
  }

  const accountId = process.env.TF_VAR_cloudflare_account_id
  const token = process.env.CLOUDFLARE_API_TOKEN
  if (!accountId || !token) {
    if (!accountId) missing("TF_VAR_cloudflare_account_id")
    if (!token) missing("CLOUDFLARE_API_TOKEN")
    process.exitCode = 1
    return
  }

  const code = await putSecret(write, accountId, token)
  if (code !== 0) process.exitCode = code
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  await main()
}
