import { readFileSync } from "node:fs"
import { join, dirname } from "node:path"
import { fileURLToPath } from "node:url"
const env = join(dirname(fileURLToPath(import.meta.url)), "../environment/MARKER")
const marker = readFileSync(env, "utf8").trim()
if (marker !== "good") {
  console.error("expected good marker, got", marker)
  process.exit(1)
}
