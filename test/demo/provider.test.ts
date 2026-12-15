import assert from "node:assert/strict"
import test from "node:test"
import { resolveDemoModel } from "../../src/demo/provider.ts"

function withEnv(vars: Record<string, string | undefined>, fn: () => void) {
  const prev: Record<string, string | undefined> = {}
  for (const [k, v] of Object.entries(vars)) {
    prev[k] = process.env[k]
    if (v === undefined) delete process.env[k]
    else process.env[k] = v
  }
  try {
    fn()
  } finally {
    for (const [k, v] of Object.entries(prev)) {
      if (v === undefined) delete process.env[k]
      else process.env[k] = v
    }
  }
}

test("resolveDemoModel_uses_per_role_vars", () => {
  withEnv(
    {
      DCF_DEMO_PROVIDER: "anthropic",
      DCF_DEMO_WRITER_MODEL: "claude-haiku-5-5",
      DCF_DEMO_REVIEWER_MODEL: "claude-sonnet-5-5",
      DCF_DEMO_MODEL: "ignored-when-role-set",
    },
    () => {
      assert.equal(resolveDemoModel("writer"), "claude-haiku-5-5")
      assert.equal(resolveDemoModel("reviewer"), "claude-sonnet-5-5")
    },
  )
})

test("resolveDemoModel_falls_back_to_shared_then_provider_default", () => {
  withEnv(
    {
      DCF_DEMO_PROVIDER: "anthropic",
      DCF_DEMO_WRITER_MODEL: undefined,
      DCF_DEMO_REVIEWER_MODEL: undefined,
      DCF_DEMO_MODEL: "claude-sonnet-5-5",
    },
    () => {
      assert.equal(resolveDemoModel("writer"), "claude-sonnet-5-5")
      assert.equal(resolveDemoModel("reviewer"), "claude-sonnet-5-5")
    },
  )
  withEnv(
    {
      DCF_DEMO_PROVIDER: "anthropic",
      DCF_DEMO_WRITER_MODEL: undefined,
      DCF_DEMO_REVIEWER_MODEL: undefined,
      DCF_DEMO_MODEL: undefined,
    },
    () => {
      assert.equal(resolveDemoModel("writer"), "claude-haiku-5-5")
      assert.equal(resolveDemoModel("reviewer"), "claude-sonnet-5-5")
    },
  )
})

test("resolveDemoModel_treats_empty_string_as_unset", () => {
  withEnv(
    {
      DCF_DEMO_PROVIDER: "anthropic",
      DCF_DEMO_WRITER_MODEL: "",
      DCF_DEMO_REVIEWER_MODEL: "",
      DCF_DEMO_MODEL: "",
    },
    () => {
      assert.equal(resolveDemoModel("writer"), "claude-haiku-5-5")
      assert.equal(resolveDemoModel("reviewer"), "claude-sonnet-5-5")
    },
  )
})

test("resolveDemoModel_stub_ignores_role_defaults", () => {
  withEnv(
    {
      DCF_DEMO_PROVIDER: "stub",
      DCF_DEMO_WRITER_MODEL: undefined,
      DCF_DEMO_REVIEWER_MODEL: undefined,
      DCF_DEMO_MODEL: undefined,
    },
    () => {
      assert.equal(resolveDemoModel("writer"), "stub")
      assert.equal(resolveDemoModel("reviewer"), "stub")
    },
  )
})
