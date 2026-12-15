import assert from "node:assert/strict"
import test from "node:test"
import { parseIssueBody } from "../../src/demo/parseIssue.ts"

test("parseIssue_requires_done_when_and_paths", () => {
  const bad = parseIssueBody("just a title dump")
  assert.equal(bad.ok, false)
  const good = parseIssueBody(`### In plain words
**Problem:** x
**Solution:** y
**Done when:** npm test exits 0

Allowed paths: src/**, test/**

cmd: npm test
`)
  assert.equal(good.ok, true)
  if (good.ok) {
    assert.match(good.doneWhen, /npm test/)
    assert.deepEqual(good.allowedPaths, ["src/**", "test/**"])
    assert.deepEqual(good.cmds, ["npm test"])
  }
})
