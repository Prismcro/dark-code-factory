import assert from "node:assert/strict"
import { test } from "node:test"
import { prepareCodeGenArchitecture } from "../src/holdout/codegen.ts"

test("prepareCodeGenArchitecture strips Holdout when", () => {
  const input = `# Plan

## Holdout when

npm run holdout

## Done when

npm test
`
  const out = prepareCodeGenArchitecture(input)
  assert.equal(out.includes("Holdout when"), false)
  assert.equal(out.includes("npm run holdout"), false)
  assert.equal(out.includes("## Done when"), true)
})
