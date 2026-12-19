import assert from "node:assert/strict"

const response = await fetch(new URL("/health", process.env.PILOT_TARGET_URL), {
  redirect: "error",
  signal: AbortSignal.timeout(3000),
})
assert.equal(response.status, 200)
assert.match(response.headers.get("content-type") ?? "", /^application\/json(?:\s*;|$)/i)
const body = await response.json()
assert.equal(body.status, "ok")
assert.equal(body.ready, true)
