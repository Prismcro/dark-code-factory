import assert from "node:assert/strict"
import test from "node:test"
import { buildReworkMessages } from "../../src/demo/rework.ts"
import { runReviewReworkLoop } from "../../src/demo/reviewLoop.ts"

test("test_rework_messages_include_review_not_writer_transcript", () => {
  const m = buildReworkMessages({
    issueBody: "plan",
    diff: "diff",
    reviewBody: "fix the test",
  })
  assert.match(m.messages[0]!.content, /fix the test/)
  assert.match(m.messages[0]!.content, /plan/)
  assert.ok(!("writerTranscript" in m))
  assert.equal(
    (m as { writerTranscript?: string }).writerTranscript,
    undefined,
  )
})

test("test_loop_approves_on_first_approve", async () => {
  let reviews = 0
  const r = await runReviewReworkLoop({
    maxReworkRounds: 2,
    review: async () => {
      reviews++
      return { event: "APPROVE" as const, body: "ok" }
    },
    rework: async () => ({ ok: true as const }),
  })
  assert.equal(r.status, "approved")
  assert.equal(r.rounds, 1)
  assert.equal(reviews, 1)
})

test("test_loop_reworks_once_then_approves", async () => {
  let reviews = 0
  let reworks = 0
  const r = await runReviewReworkLoop({
    maxReworkRounds: 2,
    review: async () => {
      reviews++
      if (reviews === 1) return { event: "REQUEST_CHANGES" as const, body: "fix" }
      return { event: "APPROVE" as const, body: "ok" }
    },
    rework: async () => {
      reworks++
      return { ok: true as const }
    },
  })
  assert.equal(r.status, "approved")
  assert.equal(reworks, 1)
  assert.equal(reviews, 2)
})

test("test_loop_exhausts_after_two_reworks_still_request_changes", async () => {
  let reworks = 0
  const r = await runReviewReworkLoop({
    maxReworkRounds: 2,
    review: async () => ({ event: "REQUEST_CHANGES" as const, body: "still bad" }),
    rework: async () => {
      reworks++
      return { ok: true as const }
    },
  })
  assert.equal(r.status, "changes_exhausted")
  assert.equal(reworks, 2)
  assert.ok(!(r.status === "approved"))
})
