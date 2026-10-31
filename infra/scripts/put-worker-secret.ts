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

async function main(): Promise<void> {
  const [, , secretName, tfVarName] = process.argv
  if (!secretName || !tfVarName) {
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
    process.exitCode = 1
    return
  }

  const url = `https://api.cloudflare.com/client/v4/accounts/${accountId}/workers/scripts/dark-code-factory/secrets`
  const response = await fetch(url, {
    method: write.method,
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ name: write.name, text: write.text, type: write.type }),
  })
  const body = await response.text()
  if (!response.ok) {
    process.stderr.write(`${response.status} ${response.statusText}\n${body}\n`)
    process.exitCode = 1
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  await main()
}
