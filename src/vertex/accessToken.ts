import { execFileSync } from "node:child_process"

/** Token for Vertex API calls from operator laptop or GitHub Actions (WIF). */
export function getGoogleAccessToken(): string {
  const args =
    process.env.CLOUDSDK_AUTH_CREDENTIAL_FILE_OVERRIDE ||
    process.env.GOOGLE_APPLICATION_CREDENTIALS
      ? ["auth", "print-access-token"]
      : ["auth", "application-default", "print-access-token"]
  return execFileSync("gcloud", args, { encoding: "utf8" }).trim()
}