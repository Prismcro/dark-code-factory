import assert from "node:assert/strict"
import test from "node:test"
import { runReviewReworkLoop } from "../../src/demo/reviewLoop.ts"

test("review_rework_alternates_reviewer_then_writer_models", async () => {
  const writerModel = "muse-ember-1.1"
  const reviewerModel = "gemini-3.7-flash"
  const sequence: string[] = []
  const r = await runReviewReworkLoop({
    maxReworkRounds: 2,
    review: async () => {
      sequence.push(reviewerModel)
      return { event: "REQUEST_CHANGES" as const, body: "fix tests" }
    },
    rework: async () => {
      sequence.push(writerModel)
      return { ok: true as const }
    },
  })
  assert.equal(r.status, "changes_exhausted")
  assert.deepEqual(sequence, [
    reviewerModel,
    writerModel,
    reviewerModel,
    writerModel,
    reviewerModel,
  ])
})