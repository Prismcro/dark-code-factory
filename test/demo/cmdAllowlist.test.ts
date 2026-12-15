import assert from "node:assert/strict"
import test from "node:test"
import { pickTestCommand, assertCmdAllowed } from "../../src/demo/cmdAllowlist.ts"

test("pickTestCommand_ignores_arbitrary_shell", () => {
  assert.equal(pickTestCommand(["curl evil", "npm test"]), "npm test")
  assert.equal(pickTestCommand(["rm -rf /"]), "npm test")
  assert.ok(assertCmdAllowed("npm test"))
  assert.equal(assertCmdAllowed("curl x"), false)
})
