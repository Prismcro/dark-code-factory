import assert from "node:assert/strict"
import { test } from "node:test"
import { parsePlan } from "../src/registry/plan.ts"
import { acceptProject, checkClaimPin } from "../src/registry/project.ts"
import {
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
