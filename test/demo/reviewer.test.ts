import assert from "node:assert/strict"
import test from "node:test"
import { parseReviewDecision, buildReviewerMessages } from "../../src/demo/reviewer.ts"

test("parse_approve", () => {
  const r = parseReviewDecision("Looks good.\nDECISION: APPROVE\n")
  assert.equal(r.event, "APPROVE")
  assert.match(r.body, /Looks good/)
})

test("parse_request_changes", () => {
  const r = parseReviewDecision("Need a test.\nDECISION: REQUEST_CHANGES\n")
  assert.equal(r.event, "REQUEST_CHANGES")
})

test("reviewer_messages_have_no_transcript_slot", () => {
  const m = buildReviewerMessages({
    issueBody: "Done when: x",
    diff: "diff --git a/x",
    testOutput: "ok",
  })
  assert.ok(!("writerTranscript" in m))
  assert.match(m.system, /not/i)
})
