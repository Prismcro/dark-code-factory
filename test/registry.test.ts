import assert from "node:assert/strict"
import { test } from "node:test"
import { parsePlan } from "../src/registry/plan.ts"
import { acceptProject } from "../src/registry/project.ts"
import {
  planMarkdown,
  settings,
  widgetEvidence,
  widgetPath,
  widgetYaml,
  widgetYamlWithSwitch,
} from "./fixture.ts"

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
