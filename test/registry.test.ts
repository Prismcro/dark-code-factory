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
