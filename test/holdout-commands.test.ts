import assert from "node:assert/strict"
import { test } from "node:test"
import { parseHoldoutLines, validateHoldoutCommands } from "../src/holdout/commands.ts"

test("parseHoldoutLines skips blanks and headings", () => {
  assert.deepEqual(parseHoldoutLines("## Holdout when\n\nnpm run holdout\n\nHTTP /a\n"), [
    "npm run holdout",
    "HTTP /a",
  ])
})

test("validateHoldoutCommands accepts allowlist and HTTP paths", () => {
  assert.deepEqual(
    validateHoldoutCommands(["npm run holdout", "HTTP /health"], ["npm run holdout"]),
    {
      ok: true,
      checks: [
        { kind: "command", command: "npm run holdout" },
        { kind: "http", path: "/health" },
      ],
    },
  )
  assert.deepEqual(validateHoldoutCommands(["http /ready"], []), {
    ok: true,
    checks: [{ kind: "http", path: "/ready" }],
  })
})

test("validateHoldoutCommands refuses unknown commands and bad HTTP", () => {
  assert.deepEqual(validateHoldoutCommands(["npm run evil"], ["npm run holdout"]), {
    ok: false,
    refusal: { code: "holdout_command_not_allowed", line: "npm run evil" },
  })
  assert.deepEqual(validateHoldoutCommands(["HTTP health"], []), {
    ok: false,
    refusal: { code: "holdout_command_not_allowed", line: "HTTP health" },
  })
  assert.deepEqual(validateHoldoutCommands(["HTTP //evil.example/x"], []), {
    ok: false,
    refusal: { code: "holdout_command_not_allowed", line: "HTTP //evil.example/x" },
  })
})
