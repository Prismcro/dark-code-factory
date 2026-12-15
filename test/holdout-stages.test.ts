import assert from "node:assert/strict"
import { test } from "node:test"
import {
  decideBuildHoldout,
  decideVerifyHoldout,
  publishJobContract,
  type HoldoutStageResult,
} from "../src/holdout/stages.ts"

const fail: HoldoutStageResult = {
  passed: false,
  summary: "holdout failed",
  failureNames: ["HTTP /acceptance"],
  errorOutput: "expected 200 got 500",
}

const pass: HoldoutStageResult = {
  passed: true,
  summary: "holdout ok",
  failureNames: [],
  errorOutput: "",
}

test("build HOLDOUT failure retries CODE GEN without holdout source field", () => {
  const decision = decideBuildHoldout(fail)
  assert.deepEqual(decision, {
    next: "retry_code_gen",
    spendExecutionRetry: true,
    context: { failureNames: ["HTTP /acceptance"], errorOutput: "expected 200 got 500" },
  })
  assert.equal("holdoutSource" in decision, false)
})

test("build HOLDOUT pass continues to code review", () => {
  assert.deepEqual(decideBuildHoldout(pass), { next: "code_review" })
})

test("verify HOLDOUT failure escalates without spending a retry", () => {
  assert.deepEqual(decideVerifyHoldout(fail), {
    next: "escalate",
    spendExecutionRetry: false,
    reason: "holdout failed",
  })
})

test("verify HOLDOUT pass continues to publish", () => {
  assert.deepEqual(decideVerifyHoldout(pass), { next: "publish" })
})

test("publish job contract forbids boot, checks, and holdout", () => {
  assert.deepEqual(publishJobContract, {
    mayBootTarget: false,
    mayRunHoldout: false,
    mayRunChecks: false,
    runsPathGate: true,
  })
})
