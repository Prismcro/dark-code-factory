import assert from "node:assert/strict"
import { test } from "node:test"
import { decideClaim } from "../src/registry/claim.ts"
import { parsePlan } from "../src/registry/plan.ts"
import { acceptProject, checkClaimPin } from "../src/registry/project.ts"
import {
  claimSituation,
  planMarkdown,
  settings,
  widgetEvidence,
  widgetPath,
  widgetYaml,
  widgetYamlWithSwitch,
} from "./fixture.ts"

const open = { exists: true, appInstalled: true }

test("a project file and a four-section plan are accepted", () => {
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
      },
    },
  })

  const switched = acceptProject(widgetPath, widgetYamlWithSwitch, widgetEvidence, settings)
  assert.equal(switched.ok, true)
  if (!switched.ok) return
  assert.equal(switched.project.mergeSwitch, true)
  assert.equal(switched.project.tokenCap, 1)
  assert.deepEqual(switched.project.run.checks, ["npx playwright test"])

  assert.deepEqual(parsePlan(planMarkdown), {
    ok: true,
    plan: {
      prd: "The widget lists items.",
      architecture: "One page.",
      doneWhen: "GET /health returns 200",
      allowedPaths: "src/**",
    },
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

test("a blank section is missing, and every missing heading is named", () => {
  assert.deepEqual(
    parsePlan("# PRD\n\n# Architecture\nOne page.\n# Done when\n \n# Allowed paths\nsrc/**\n"),
    { ok: false, refusal: { code: "missing_section", sections: ["PRD", "Done when"] } },
  )
})

test("a heading that is not the exact title does not fill the section", () => {
  const markdown = planMarkdown.replace("# Done when", "# Done When").replace("# PRD", "# PRD ")
  assert.deepEqual(parsePlan(markdown), {
    ok: false,
    refusal: { code: "missing_section", sections: ["PRD", "Done when"] },
  })
})

test("the first repeated heading is a duplicate section", () => {
  const markdown = "# PRD\nOne.\n# PRD\nTwo.\n# Architecture\nA.\n"
  assert.deepEqual(parsePlan(markdown), {
    ok: false,
    refusal: { code: "duplicate_section", section: "PRD" },
  })
})

test("Done when is kept as text, and other headings stay in the body", () => {
  const markdown = [
    "Preamble stays out of every section.",
    "## PRD",
    "See the note.",
    "### Note",
    "still the PRD",
    "# Architecture",
    "One page.",
    "# Done when",
    "curl https://example.com",
    "# Allowed paths",
    "src/**",
  ].join("\n")
  assert.deepEqual(parsePlan(markdown), {
    ok: true,
    plan: {
      prd: "See the note.\n### Note\nstill the PRD",
      architecture: "One page.",
      doneWhen: "curl https://example.com",
      allowedPaths: "src/**",
    },
  })
})

test("a plan with Windows line endings has the same four sections", () => {
  assert.deepEqual(parsePlan(planMarkdown.replaceAll("\n", "\r\n")), parsePlan(planMarkdown))
})

test("a plan with a leading byte-order mark has the same four sections", () => {
  assert.deepEqual(parsePlan("\uFEFF" + planMarkdown), parsePlan(planMarkdown))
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
      handoff: { status: "unavailable" },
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
      handoff: { status: "unavailable" },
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
      handoff: { status: "unavailable" },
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
      handoff: { status: "unavailable" },
    }),
    { move: "escalate", fault: { code: "pin_mismatch", repo: "shopup-vip/widget", expected: "shopup-vip/renamed" } },
  )
})

test("a missing or unreadable handoff returns to architecture", () => {
  assert.deepEqual(
    decideClaim({
      ...claimSituation,
      row: { status: "claimed" },
      handoff: { status: "unavailable" },
    }),
    { move: "return_to_architecture", fault: { code: "handoff_unavailable" } },
  )
})

test("a short plan and a repeated section keep their own faults", () => {
  assert.deepEqual(
    decideClaim({
      ...claimSituation,
      row: { status: "claimed" },
      handoff: { status: "missing_section", sections: ["Done when", "PRD"] },
    }),
    {
      move: "return_to_architecture",
      fault: {
        code: "missing_section",
        sections: ["Done when", "PRD"],
        categories: ["missing-done-when", "missing-prd"],
      },
    },
  )
  assert.deepEqual(
    decideClaim({
      ...claimSituation,
      row: { status: "claimed" },
      handoff: { status: "duplicate_section", section: "PRD" },
    }),
    { move: "return_to_architecture", fault: { code: "duplicate_section", section: "PRD", category: "duplicate-prd" } },
  )
  assert.deepEqual(
    decideClaim({
      ...claimSituation,
      row: { status: "claimed" },
      handoff: { status: "missing_section", sections: ["Allowed paths", "Architecture"] },
    }),
    {
      move: "return_to_architecture",
      fault: {
        code: "missing_section",
        sections: ["Allowed paths", "Architecture"],
        categories: ["missing-allowed-paths", "missing-architecture"],
      },
    },
  )
})

test("two spent architecture returns still return, and the third escalates", () => {
  const unavailable = { ...claimSituation, row: { status: "claimed" as const }, handoff: { status: "unavailable" as const } }
  assert.deepEqual(decideClaim({ ...unavailable, architectureReturnsUsed: 2 }), {
    move: "return_to_architecture",
    fault: { code: "handoff_unavailable" },
  })
  assert.deepEqual(decideClaim({ ...unavailable, architectureReturnsUsed: 3 }), {
    move: "escalate",
    fault: { code: "handoff_unavailable" },
  })
})

test("a bound job is ignored even when the row is unadvanceable", () => {
  assert.deepEqual(
    decideClaim({
      ...claimSituation,
      registered: null,
      row: { status: "dispatched", jobBound: true },
      column: "other",
      handoff: { status: "unavailable" },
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

test("a negative or fractional architecture return count escalates", () => {
  const unavailable = { ...claimSituation, row: { status: "claimed" as const }, handoff: { status: "unavailable" as const } }
  for (const architectureReturnsUsed of [-1, 1.5]) {
    assert.deepEqual(decideClaim({ ...unavailable, architectureReturnsUsed }), {
      move: "escalate",
      fault: { code: "handoff_unavailable" },
    })
  }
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
      handoff: { status: "unavailable" },
    }),
    { move: "dispatch", setInProgress: false },
  )
})
