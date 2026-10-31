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

export const widgetEvidence = {
  board: { id: "84", name: "widget" },
  repo: { exists: true, appInstalled: true },
}

export const planMarkdown = `# PRD
The widget lists items.

# Architecture
One page.

# Done when
GET /health returns 200

# Allowed paths
src/**
`
