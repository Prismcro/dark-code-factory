import type { ClaimSituation } from "../src/registry/types.ts"

export const settings = {
  owner: "shopup-vip",
  factoryRepo: "shopup-vip/dark-code-factory",
}

export const widgetPath = "projects/widget.yaml"

export const widgetYaml = `board_id: "84"
repo: shopup-vip/widget
run:
  setup: npm ci
  boot: npm start
  ready:
    path: /health
    timeout_seconds: 30
`

export const widgetYamlWithSwitch = `board_id: "84"
repo: shopup-vip/widget
merge_switch: true
token_cap: 1
run:
  setup: npm ci
  boot: npm start
  ready:
    path: /health
    timeout_seconds: 30
  checks:
    - npx playwright test
`

export const widgetYamlWithHoldout = `board_id: "84"
repo: shopup-vip/widget
run:
  setup: npm ci
  boot: npm start
  ready:
    path: /health
    timeout_seconds: 30
  holdout_checks:
    - npm run holdout
`

export const widgetEvidence = {
  board: { id: "84", name: "widget" },
  repo: { exists: true, appInstalled: true },
}

export const claimSituation: ClaimSituation = {
  registered: { repo: "shopup-vip/widget" },
  row: { status: "none", lock: "open" },
  column: "ready_to_build",
  board: { id: "84", name: "widget" },
  owner: settings.owner,
  files: { status: "ok", spec: "feature-spec.md", architecture: "checkout-plan.md", holdout: null },
  architectureReturnsUsed: 0,
  unadvanceable: false,
}
