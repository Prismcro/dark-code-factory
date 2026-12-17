#!/usr/bin/env node
import { isInvalidVertexValue } from "../src/vertex/env.ts"
import type { EnvironmentBindings } from "../src/vertex/env.ts"

function main(): void {
  const environment = process.argv[2]
  if (!environment) {
    console.error("usage: vertex-export-bindings.ts <dev|prod>")
    process.exit(2)
  }
  const env = process.env
  const keys = [
    "VERTEX_PROJECT_ID",
    "VERTEX_DEPLOY_SERVICE_ACCOUNT",
    "VERTEX_INVOKE_SERVICE_ACCOUNT",
    "VERTEX_STATE_BUCKET",
  ] as const
  for (const k of keys) {
    if (isInvalidVertexValue(env[k])) {
      console.error(`cannot export bindings: ${k} is unset for ${environment}`)
      process.exit(1)
    }
  }
  const bindings: EnvironmentBindings = {
    [environment]: {
      projectId: env.VERTEX_PROJECT_ID!.trim(),
      deployServiceAccount: env.VERTEX_DEPLOY_SERVICE_ACCOUNT!.trim(),
      invokeServiceAccount: env.VERTEX_INVOKE_SERVICE_ACCOUNT!.trim(),
      stateBucket: env.VERTEX_STATE_BUCKET!.trim(),
    },
  }
  console.log(`VERTEX_ENVIRONMENT_BINDINGS_JSON=${JSON.stringify(bindings)}`)
}

main()