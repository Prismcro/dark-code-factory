import assert from "node:assert/strict"
import { test } from "node:test"
import { decideClaim } from "../src/registry/claim.ts"
import { matchTicketFiles } from "../src/registry/plan.ts"
import { acceptProject, checkClaimPin } from "../src/registry/project.ts"
import {
  claimSituation,
  settings,
  widgetEvidence,
  widgetPath,
  widgetYaml,
  widgetYamlWithHoldout,
  widgetYamlWithSwitch,
} from "./fixture.ts"

const open = { exists: true, appInstalled: true }

test("a project file and the spec and architecture filenames are accepted", () => {
  assert.deepEqual(acceptProject(widgetPath, widgetYaml, widgetEvidence, settings), {
    ok: true,
    project: {
      boardId: "84",
      boardName: "widget",
      repo: "shopup-vip/widget",
      mergeSwitch: false,
      tokenCap: 200000,
      run: {
        setup: "npm ci",
        boot: "npm start",
        ready: { path: "/health", timeout_seconds: 30 },
        env: {},
        services: [],
        checks: [],
        holdout_checks: [],
      },
    },
  })

  const switched = acceptProject(widgetPath, widgetYamlWithSwitch, widgetEvidence, settings)
  assert.equal(switched.ok, true)
  if (!switched.ok) return
  assert.equal(switched.project.mergeSwitch, true)
  assert.equal(switched.project.tokenCap, 1)
  assert.deepEqual(switched.project.run.checks, ["npx playwright test"])
  assert.deepEqual(switched.project.run.holdout_checks, [])

  const withHoldout = acceptProject(widgetPath, widgetYamlWithHoldout, widgetEvidence, settings)
  assert.equal(withHoldout.ok, true)
  if (!withHoldout.ok) return
  assert.deepEqual(withHoldout.project.run.holdout_checks, ["npm run holdout"])

  assert.deepEqual(matchTicketFiles(["feature-spec.md", "checkout-plan.md", "notes.png"]), {
    status: "ok",
    spec: "feature-spec.md",
    architecture: "checkout-plan.md",
    holdout: null,
  })
})

test("holdout_checks empty string is malformed and unknown run keys stay malformed", () => {
  const emptyHoldout = widgetYaml.replace(
    "timeout_seconds: 30",
    'timeout_seconds: 30\n  holdout_checks:\n    - ""',
  )
  assert.deepEqual(acceptProject(widgetPath, emptyHoldout, widgetEvidence, settings), {
    ok: false,
    refusal: { code: "project_malformed" },
  })
  const unknownKey = widgetYaml.replace("timeout_seconds: 30", "timeout_seconds: 30\n  mystery: true")
  assert.deepEqual(acceptProject(widgetPath, unknownKey, widgetEvidence, settings), {
    ok: false,
    refusal: { code: "project_malformed" },
  })
})

test("matchTicketFiles accepts optional holdout and rejects duplicates", () => {
  assert.deepEqual(matchTicketFiles(["a-spec.md", "b-plan.md"]), {
    status: "ok",
    spec: "a-spec.md",
    architecture: "b-plan.md",
    holdout: null,
  })
  assert.deepEqual(matchTicketFiles(["a-spec.md", "b-plan.md", "acc-holdout.md"]), {
    status: "ok",
    spec: "a-spec.md",
    architecture: "b-plan.md",
    holdout: "acc-holdout.md",
  })
  assert.deepEqual(matchTicketFiles(["a-spec.md", "b-plan.md", "one-holdout.md", "two-holdout.md"]), {
    status: "unavailable",
    files: ["holdout"],
  })
  assert.deepEqual(matchTicketFiles(["holdout-spec.md", "checkout-plan.md"]), {
    status: "ok",
    spec: "holdout-spec.md",
    architecture: "checkout-plan.md",
    holdout: null,
  })
})

test("a board name that cannot be one repository segment is illegal", () => {
  for (const [path, name] of [
    ["projects/.yaml", ""],
    ["projects/..yaml", "."],
    ["projects/...yaml", ".."],
    ["projects/a/b.yaml", "a/b"],
  ] as const) {
    assert.deepEqual(acceptProject(path, widgetYaml, { board: null, repo: { exists: false, appInstalled: false } }, settings), {
      ok: false,
      refusal: { code: "board_name_illegal", name },
    })
  }
})

test("a file that is not the project shape is malformed", () => {
  const cases = [
    ["projects/widget.yml", widgetYaml],
    ["projects/widget.yaml", widgetYaml.replace('board_id: "84"', "board_id: 84")],
    ["projects/widget.yaml", widgetYaml.replace("repo: shopup-vip/widget", "repo: shopup-vip/other")],
    ["projects/widget.yaml", widgetYaml.replace("setup: npm ci", 'setup: ""')],
    ["projects/widget.yaml", "token_cap: 0\n" + widgetYaml],
    ["projects/widget.yaml", "board_repo: other/elsewhere\n" + widgetYaml],
    ["projects/widget.yaml", widgetYaml.replace("timeout_seconds: 30", "timeout_seconds: 0")],
    ["projects/widget.yaml", widgetYaml.replace("timeout_seconds: 30", "timeout_seconds: 30\n  env:\n    TOKEN: 1")],
    ["projects/widget.yaml", widgetYaml.replace("timeout_seconds: 30", 'timeout_seconds: 30\n  services:\n    - ""')],
  ] as const
  for (const [path, text] of cases) {
    assert.deepEqual(acceptProject(path, text, widgetEvidence, settings), {
      ok: false,
      refusal: { code: "project_malformed" },
    })
  }
})

test("a missing board wins over a missing repository", () => {
  assert.deepEqual(
    acceptProject(widgetPath, widgetYaml, { board: null, repo: { exists: false, appInstalled: false } }, settings),
    { ok: false, refusal: { code: "board_missing" } },
  )
})

test("a different board id is a mismatch", () => {
  assert.deepEqual(
    acceptProject(widgetPath, widgetYaml, { board: { id: "99", name: "widget" }, repo: open }, settings),
    { ok: false, refusal: { code: "board_id_mismatch", fileBoardId: "84", evidenceBoardId: "99" } },
  )
})

test("a missing repository wins over an App that is also not installed", () => {
  assert.deepEqual(
    acceptProject(widgetPath, widgetYaml, { board: widgetEvidence.board, repo: { exists: false, appInstalled: false } }, settings),
    { ok: false, refusal: { code: "repo_missing", repo: "shopup-vip/widget" } },
  )
})

test("an existing repository without the App installed is refused", () => {
  assert.deepEqual(
    acceptProject(widgetPath, widgetYaml, { board: widgetEvidence.board, repo: { exists: true, appInstalled: false } }, settings),
    { ok: false, refusal: { code: "app_not_installed", repo: "shopup-vip/widget" } },
  )
})

test("a pin that is not owner plus the current board name is a mismatch", () => {
  assert.deepEqual(
    acceptProject(widgetPath, widgetYaml, { board: { id: "84", name: "renamed" }, repo: open }, settings),
    { ok: false, refusal: { code: "pin_mismatch", repo: "shopup-vip/widget", expected: "shopup-vip/renamed" } },
  )
})

test("the factory repository is refused after the pin matches", () => {
  const path = "projects/dark-code-factory.yaml"
  const text = widgetYaml.replaceAll("widget", "dark-code-factory")
  assert.deepEqual(
    acceptProject(path, text, { board: { id: "84", name: "dark-code-factory" }, repo: open }, settings),
    { ok: false, refusal: { code: "factory_repo", repo: "shopup-vip/dark-code-factory" } },
  )
})

test("a renamed board wins over the factory-repo check", () => {
  const text = widgetYaml.replace("repo: shopup-vip/widget", "repo: shopup-vip/dark-code-factory")
  assert.deepEqual(
    acceptProject("projects/dark-code-factory.yaml", text, { board: { id: "84", name: "renamed" }, repo: open }, settings),
    { ok: false, refusal: { code: "pin_mismatch", repo: "shopup-vip/dark-code-factory", expected: "shopup-vip/renamed" } },
  )
})

test("claim accepts the board name that matches the pin", () => {
  const accepted = acceptProject(widgetPath, widgetYaml, widgetEvidence, settings)
  assert.equal(accepted.ok, true)
  if (!accepted.ok) return
  assert.deepEqual(checkClaimPin(accepted.project.repo, { id: "999", name: "widget" }, settings.owner), {
    ok: true,
  })
})

test("claim refuses a missing board", () => {
  assert.deepEqual(checkClaimPin("shopup-vip/widget", null, settings.owner), {
    ok: false,
    refusal: { code: "board_missing" },
  })
})

test("claim refuses a renamed board without changing the pin", () => {
  assert.deepEqual(checkClaimPin("shopup-vip/widget", { id: "84", name: "renamed" }, settings.owner), {
    ok: false,
    refusal: { code: "pin_mismatch", repo: "shopup-vip/widget", expected: "shopup-vip/renamed" },
  })
})

test("filenames match by spec and plan, ignoring case and other characters", () => {
  assert.deepEqual(matchTicketFiles(["SPEC.MD", "My-Plan.md"]), {
    status: "ok",
    spec: "SPEC.MD",
    architecture: "My-Plan.md",
    holdout: null,
  })
  assert.deepEqual(matchTicketFiles(["readme.md", "shot.png"]), {
    status: "unavailable",
    files: ["spec", "architecture"],
  })
  assert.deepEqual(matchTicketFiles(["a-spec.md", "b-spec.md", "checkout-plan.md"]), {
    status: "unavailable",
    files: ["spec"],
  })
  assert.deepEqual(matchTicketFiles(["spec-plan.md"]), {
    status: "unavailable",
    files: ["spec", "architecture"],
  })
})

test("an open lock on a ready ticket is a claim", () => {
  assert.deepEqual(decideClaim(claimSituation), { move: "claim" })
})

test("a claimed row with a good handoff dispatches and sets In Progress", () => {
  assert.deepEqual(
    decideClaim({
      ...claimSituation,
      row: { status: "claimed" },
      board: { id: "999", name: "widget" },
    }),
    { move: "dispatch", setInProgress: true },
  )
})

test("an open lock is a claim even when the pin and the handoff would fail", () => {
  assert.deepEqual(
    decideClaim({
      ...claimSituation,
      board: { id: "84", name: "renamed" },
      files: { status: "unavailable", files: ["spec"] },
      unadvanceable: true,
    }),
    { move: "claim" },
  )
})

test("an unregistered ticket with no row is ignored", () => {
  assert.deepEqual(decideClaim({ ...claimSituation, registered: null }), { move: "ignore" })
})

test("a lost lock releases without deleting a row", () => {
  assert.deepEqual(
    decideClaim({
      ...claimSituation,
      row: { status: "none", lock: "lost" },
      column: "other",
      files: { status: "unavailable", files: ["spec"] },
      board: { id: "84", name: "renamed" },
    }),
    { move: "release", deleteRow: false },
  )
})

test("a ticket that is not Ready to Build is ignored", () => {
  assert.deepEqual(decideClaim({ ...claimSituation, column: "other" }), { move: "ignore" })
})

test("an unadvanceable claimed row releases even when the pin mismatches", () => {
  assert.deepEqual(
    decideClaim({
      ...claimSituation,
      row: { status: "claimed" },
      unadvanceable: true,
      board: { id: "84", name: "renamed" },
      files: { status: "unavailable", files: ["spec"] },
    }),
    { move: "release", deleteRow: true },
  )
})

test("a claimed row on an unregistered board releases and deletes the row", () => {
  assert.deepEqual(
    decideClaim({ ...claimSituation, row: { status: "claimed" }, registered: null }),
    { move: "release", deleteRow: true },
  )
})

test("a moved card releases even when the pin would mismatch", () => {
  assert.deepEqual(
    decideClaim({
      ...claimSituation,
      row: { status: "claimed" },
      column: "other",
      board: { id: "84", name: "renamed" },
    }),
    { move: "release", deleteRow: true },
  )
})

test("a missing board escalates and spends nothing", () => {
  assert.deepEqual(
    decideClaim({ ...claimSituation, row: { status: "claimed" }, board: null }),
    { move: "escalate", fault: { code: "board_missing" } },
  )
})

test("a pin mismatch escalates even when the handoff is bad", () => {
  assert.deepEqual(
    decideClaim({
      ...claimSituation,
      row: { status: "claimed" },
      board: { id: "84", name: "renamed" },
      files: { status: "unavailable", files: ["spec"] },
    }),
    { move: "escalate", fault: { code: "pin_mismatch", repo: "shopup-vip/widget", expected: "shopup-vip/renamed" } },
  )
})

test("a missing or unreadable spec file escalates and spends nothing", () => {
  for (const architectureReturnsUsed of [0, 3]) {
    assert.deepEqual(
      decideClaim({
        ...claimSituation,
        row: { status: "claimed" },
        architectureReturnsUsed,
        files: { status: "unavailable", files: ["spec"] },
      }),
      { move: "escalate", fault: { code: "files_unavailable", files: ["spec"] } },
    )
  }
  assert.deepEqual(
    decideClaim({
      ...claimSituation,
      row: { status: "claimed" },
      files: { status: "unavailable", files: ["spec", "architecture"] },
    }),
    { move: "escalate", fault: { code: "files_unavailable", files: ["spec", "architecture"] } },
  )
})

test("matched files dispatch, and a heading is not a claim fault", () => {
  const files = matchTicketFiles(["# PRD is not a filename", "feature-spec.md", "checkout-plan.md"])
  assert.deepEqual(
    decideClaim({ ...claimSituation, row: { status: "claimed" }, files }),
    { move: "dispatch", setInProgress: true },
  )
})

test("a bound job is ignored even when the row is unadvanceable", () => {
  assert.deepEqual(
    decideClaim({
      ...claimSituation,
      registered: null,
      row: { status: "dispatched", jobBound: true },
      column: "other",
      files: { status: "unavailable", files: ["spec"] },
      unadvanceable: true,
    }),
    { move: "ignore" },
  )
})

test("a dispatched row on an unregistered board releases and deletes the row", () => {
  assert.deepEqual(
    decideClaim({
      ...claimSituation,
      registered: null,
      row: { status: "dispatched", jobBound: false },
    }),
    { move: "release", deleteRow: true },
  )
})

test("an unadvanceable dispatched row with no job releases and deletes the row", () => {
  assert.deepEqual(
    decideClaim({
      ...claimSituation,
      row: { status: "dispatched", jobBound: false },
      unadvanceable: true,
    }),
    { move: "release", deleteRow: true },
  )
})

test("a negative architecture return count does not block a file match", () => {
  assert.deepEqual(
    decideClaim({ ...claimSituation, row: { status: "claimed" }, architectureReturnsUsed: -1 }),
    { move: "dispatch", setInProgress: true },
  )
})

test("an unregistered board with a lost lock is ignored", () => {
  assert.deepEqual(
    decideClaim({ ...claimSituation, registered: null, row: { status: "none", lock: "lost" } }),
    { move: "ignore" },
  )
})

test("an impossible row status throws", () => {
  assert.throws(
    () => decideClaim({ ...claimSituation, row: { status: "published" } as never }),
    /impossible row status/,
  )
})

test("a good handoff still dispatches when the architecture returns are spent", () => {
  for (const architectureReturnsUsed of [3, 4]) {
    assert.deepEqual(
      decideClaim({ ...claimSituation, row: { status: "claimed" }, architectureReturnsUsed }),
      { move: "dispatch", setInProgress: true },
    )
  }
})

test("an unbound dispatched row dispatches again even when the column and the handoff are bad", () => {
  assert.deepEqual(
    decideClaim({
      ...claimSituation,
      row: { status: "dispatched", jobBound: false },
      column: "other",
      board: { id: "84", name: "renamed" },
      files: { status: "unavailable", files: ["spec"] },
    }),
    { move: "dispatch", setInProgress: false },
  )
})
