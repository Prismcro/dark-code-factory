import { fileURLToPath } from "node:url"
import { build } from "esbuild"

const root = fileURLToPath(new URL("../", import.meta.url))
await build({
  absWorkingDir: root,
  entryPoints: ["infra/worker.js"],
  outfile: "infra/.build/worker.js",
  bundle: true,
  format: "esm",
  platform: "browser",
  external: ["node:*"],
  target: "es2022",
  legalComments: "inline",
})
