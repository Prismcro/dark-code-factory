import assert from "node:assert/strict"
import test from "node:test"
import { extractDiffs } from "../../src/demo/writer.ts"
import { complete } from "../../src/demo/provider.ts"

test("test_extract_diffs_from_fenced_blocks", () => {
  const text = `Here is a patch:
\`\`\`diff
diff --git a/src/a.js b/src/a.js
--- a/src/a.js
+++ b/src/a.js
@@ -1 +1 @@
-old
+new
\`\`\`
`
  const diffs = extractDiffs(text)
  assert.equal(diffs.length, 1)
  assert.match(diffs[0]!, /diff --git/)
})

test("test_provider_env_selects_stub", async () => {
  process.env.DCF_DEMO_PROVIDER = "stub"
  const r = await complete({
    system: "s",
    messages: [{ role: "user", content: "c" }],
    model: "stub",
  })
  assert.match(r.text, /diff --git/)
})
