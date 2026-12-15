import assert from "node:assert/strict"
import { test } from "node:test"
import {
  extractHoldoutWhen,
  resolveHoldoutMarkdown,
  stripHoldoutWhen,
} from "../src/holdout/markdown.ts"

const architecture = `# Architecture

## Done when

npm test

## Holdout when

npm run holdout
HTTP /acceptance

## Allowed paths

src/**
`

test("extractHoldoutWhen reads the Holdout when body", () => {
  assert.equal(extractHoldoutWhen(architecture), "npm run holdout\nHTTP /acceptance")
  assert.equal(extractHoldoutWhen("# No holdout\n\nplain"), null)
})

test("stripHoldoutWhen removes the heading and body and leaves other sections", () => {
  const stripped = stripHoldoutWhen(architecture)
  assert.equal(stripped.includes("Holdout when"), false)
  assert.equal(stripped.includes("npm run holdout"), false)
  assert.equal(stripped.includes("## Done when"), true)
  assert.equal(stripped.includes("## Allowed paths"), true)
  assert.equal(extractHoldoutWhen(stripped), null)
})

test("resolveHoldoutMarkdown prefers attachment and flags ignored heading", () => {
  assert.deepEqual(resolveHoldoutMarkdown({ attachment: null, architectureMarkdown: architecture }), {
    source: "heading",
    markdown: "npm run holdout\nHTTP /acceptance",
    ignoredHeading: false,
  })
  assert.deepEqual(
    resolveHoldoutMarkdown({ attachment: "HTTP /from-file\n", architectureMarkdown: architecture }),
    {
      source: "attachment",
      markdown: "HTTP /from-file\n",
      ignoredHeading: true,
    },
  )
  assert.deepEqual(resolveHoldoutMarkdown({ attachment: null, architectureMarkdown: "# None\n" }), {
    source: "none",
    markdown: "",
    ignoredHeading: false,
  })
})
