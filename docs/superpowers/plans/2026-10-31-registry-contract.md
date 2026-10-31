# Registry Contract Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Accept or refuse a `projects/<board name>.yaml` file from caller-supplied evidence, check the claim-time pin, and parse a plan into its four sections.

**Architecture:** Three pure functions in one TypeScript module. `acceptProject` applies the registry checks in a fixed order and returns one refusal. `checkClaimPin` compares the current board name to the pinned repository. `parsePlan` splits markdown on the four exact headings. Callers pass evidence in. Nothing in this plan calls ShopUp, GitHub, or Supabase.

**Tech Stack:** TypeScript on Node `>=22`, run with `node --experimental-strip-types --test`. YAML via the `yaml` package at `2.9.1`. No Worker runtime.

**Spec:** `docs/superpowers/specs/2026-10-31-registry-contract-design.md`

## Global Constraints

- A project is registered, never discovered. The routing key is the board name. The repository address is `{owner}/{board name}`. The owner is one factory setting.
- The factory repository is never a build target.
- The merge switch defaults to off. A project with no token cap uses 200,000.
- The sync accepts a file only when the board exists, the repository exists, the App is installed on it, the board name equals the repository name, the repository is not this factory repository, and the `run` block is well-formed.
- At claim, the current board name is compared to the pinned repository. This function returns the mismatch. It does not create a run.
- Required plan sections are `PRD`, `Architecture`, `Done when`, and `Allowed paths`. A missing section is a missing decision.
- The first project failure wins, in the design's order: `board_name_illegal`, `project_malformed`, `board_missing`, `board_id_mismatch`, `repo_missing`, `app_not_installed`, `pin_mismatch`, `factory_repo`.
- The contract never reads a ShopUp board `repo` field. Evidence carries only board `id` and `name`.

## Review Focus

- An unquoted YAML `board_id: 84` is `project_malformed`, while an unquoted `token_cap: 200000` is the number 200000. Pinned in Task 1 and Task 2.
- A missing board and a missing repository together return only `board_missing`. Pinned in Task 3.
- A renamed board fails `checkClaimPin` even when the pinned repo still matches the registered file. Pinned in Task 4.
- A heading whose text is not exact (`Done When`, or `PRD` with a trailing space) leaves that section missing. Pinned in Task 5.
- `Done when` is returned as trimmed text. It is not matched against `checks` and it is not executed. Pinned in Task 5.

## File structure

- `package.json` — `type: module`, test script, dependency `yaml@2.9.1`.
- `src/registry/types.ts` — the result unions below.
- `src/registry/project.ts` — `acceptProject` and `checkClaimPin`.
- `src/registry/plan.ts` — `parsePlan`.
- `test/fixture.ts` — the widget project, evidence, settings, and a valid plan.
- `test/registry.test.ts` — every assertion in this plan.

`acceptProject` uses `parse` from `yaml`. Unknown keys, at the top level or under `run` or `ready`, are `project_malformed`. A path is `projects/<name>.yaml` with exactly one name segment. The name is illegal when it is empty, `.`, `..`, or contains `/`. Any other path that is not that shape is `project_malformed`.

---

### Task 1: Accept one project file and one plan

**Files:**
- Create: `package.json`
- Create: `src/registry/types.ts`
- Create: `src/registry/project.ts`
- Create: `src/registry/plan.ts`
- Create: `test/fixture.ts`
- Create: `test/registry.test.ts`

**Interfaces:**
- Consumes: nothing
- Produces:
  - `acceptProject(path: string, text: string, evidence: Evidence, settings: Settings): ProjectResult`
  - `checkClaimPin(pinnedRepo: string, board: Board | null, owner: string): ClaimResult`
  - `parsePlan(markdown: string): PlanResult`
  - `Board = { id: string; name: string }`
  - `Evidence = { board: Board | null; repo: { exists: boolean; appInstalled: boolean } }`
  - `Settings = { owner: string; factoryRepo: string }`
  - `RunBlock = { setup: string; boot: string; ready: { path: string; timeout_seconds: number }; env: Record<string, string>; services: string[]; checks: string[] }`
  - `AcceptedProject = { boardId: string; boardName: string; repo: string; mergeSwitch: boolean; tokenCap: number; run: RunBlock }`
  - `ProjectResult = { ok: true; project: AcceptedProject } | { ok: false; refusal: ProjectRefusal }`
  - `ClaimResult = { ok: true } | { ok: false; refusal: { code: "board_missing" } | { code: "pin_mismatch"; repo: string; expected: string } }`
  - `Plan = { prd: string; architecture: string; doneWhen: string; allowedPaths: string }`
  - `PlanResult = { ok: true; plan: Plan } | { ok: false; refusal: { code: "duplicate_section"; section: string } | { code: "missing_section"; sections: string[] } }`
  - `ProjectRefusal` codes and fields, as asserted in Tasks 2 and 3: `board_name_illegal` carries `name`; `project_malformed` carries only `code`; `board_id_mismatch` carries `fileBoardId` and `evidenceBoardId`; `repo_missing`, `app_not_installed`, and `factory_repo` carry `repo`; `pin_mismatch` carries `repo` and `expected`.

- [ ] **Step 1: Write the failing test**

Create `test/fixture.ts` exporting these values. `widgetYaml` omits `merge_switch`, `token_cap`, `env`, `services`, and `checks`. `widgetYamlWithSwitch` is the same file plus `merge_switch: true`, `token_cap: 1`, and `checks: ["npx playwright test"]` under `run`.

```ts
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
```

```ts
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
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --experimental-strip-types --test --test-name-pattern "a project file and a four-section plan are accepted" test/registry.test.ts`

Expected: FAIL because `../src/registry/project.ts` does not exist.

- [ ] **Step 3: Implement the two functions for this fixture**

Add `package.json` with `"type": "module"`, `"engines": { "node": ">=22" }`, script `"test": "node --experimental-strip-types --test test/*.test.ts"`, and dependency `"yaml": "2.9.1"`. Run `npm install`.

Define every type in this task's Interfaces in `src/registry/types.ts`, including the full `ProjectRefusal` union. Implement `acceptProject` and `parsePlan` so the fixture passes. Fill omitted `merge_switch`, `token_cap`, `env`, `services`, and `checks` with `false`, `200000`, `{}`, `[]`, and `[]`. Copy a present `checks` list through. Trim each plan body. `checkClaimPin` returns `{ ok: true }` until Task 4.

- [ ] **Step 4: Run the test to verify it passes**

Run: `node --experimental-strip-types --test test/registry.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add package.json package-lock.json src/registry test
git commit -m "feat: accept a project file and a four-section plan"
```

---

### Task 2: Refuse an illegal name or a malformed file

**Files:**
- Modify: `src/registry/project.ts`
- Modify: `test/registry.test.ts`

**Interfaces:**
- Consumes: `acceptProject` from Task 1
- Produces: the same `acceptProject`, now returning `board_name_illegal` or `project_malformed` before it looks at evidence

- [ ] **Step 1: Write the failing tests**

```ts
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
    ["projects/widget.yaml", widgetYaml.replace("setup: npm ci", "setup: \"\"")],
    ["projects/widget.yaml", "token_cap: 0\n" + widgetYaml],
    ["projects/widget.yaml", "board_repo: other/elsewhere\n" + widgetYaml],
    ["projects/widget.yaml", widgetYaml.replace("timeout_seconds: 30", "timeout_seconds: 0")],
    ["projects/widget.yaml", widgetYaml.replace("timeout_seconds: 30", "timeout_seconds: 30\n  env:\n    TOKEN: 1")],
    ["projects/widget.yaml", widgetYaml.replace("timeout_seconds: 30", "timeout_seconds: 30\n  services:\n    - \"\"")],
  ] as const
  for (const [path, text] of cases) {
    assert.deepEqual(acceptProject(path, text, widgetEvidence, settings), {
      ok: false,
      refusal: { code: "project_malformed" },
    })
  }
})
```

`setup: ""` is an empty string. `board_id: 84` is a YAML number. `board_repo` is an unknown key and is not read as the repository. A stem that differs from the name segment of `repo` is malformed. Evidence is the happy-path evidence on the malformed cases, so the refusal is the shape, not the board.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --experimental-strip-types --test --test-name-pattern "illegal|malformed" test/registry.test.ts`

Expected: FAIL. The Task 1 accept path does not return these refusals.

- [ ] **Step 3: Implement the first two refusals in `acceptProject`**

Check the path, then the YAML shape, before evidence. `repo` has exactly one `/`. The name segment is the part after it and equals the filename stem. `board_id` is a string. `token_cap`, when present, is an integer ≥ 1. `setup`, `boot`, and `ready.path` are non-empty strings. `ready.timeout_seconds` is an integer ≥ 1. `env` is a map of strings to strings. `services` and `checks` are lists of non-empty strings. Unknown keys are malformed.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --experimental-strip-types --test test/registry.test.ts`

Expected: PASS, including the Task 1 test.

- [ ] **Step 5: Commit**

```bash
git add src/registry/project.ts test/registry.test.ts
git commit -m "feat: refuse an illegal or malformed project file"
```

---

### Task 3: Refuse a project the evidence does not support

**Files:**
- Modify: `src/registry/project.ts`
- Modify: `test/registry.test.ts`

**Interfaces:**
- Consumes: `acceptProject` from Task 2
- Produces: the same function, now returning one evidence refusal after the file checks pass

- [ ] **Step 1: Write the failing tests**

Use `widgetPath` and `widgetYaml` for every case.

```ts
const open = { exists: true, appInstalled: true }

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
  const text = widgetYaml
    .replaceAll("widget", "dark-code-factory")
  assert.deepEqual(
    acceptProject(path, text, { board: { id: "84", name: "dark-code-factory" }, repo: open }, settings),
    { ok: false, refusal: { code: "factory_repo", repo: "shopup-vip/dark-code-factory" } },
  )
})
```

`replaceAll("widget", "dark-code-factory")` also rewrites `board_id` only if that string contains `widget`. It does not. It rewrites `repo` and nothing else in the fixture.

```ts
test("a renamed board wins over the factory-repo check", () => {
  const text = widgetYaml.replace("repo: shopup-vip/widget", "repo: shopup-vip/dark-code-factory")
  assert.deepEqual(
    acceptProject("projects/dark-code-factory.yaml", text, { board: { id: "84", name: "renamed" }, repo: open }, settings),
    { ok: false, refusal: { code: "pin_mismatch", repo: "shopup-vip/dark-code-factory", expected: "shopup-vip/renamed" } },
  )
})
```

The rename case on `projects/widget.yaml` returns `pin_mismatch`, not `factory_repo`, because that file's repo is `shopup-vip/widget`. The factory-repo file with a renamed board also returns `pin_mismatch`, because the pin check comes first. `replace("repo: shopup-vip/widget", "repo: shopup-vip/dark-code-factory")` changes only the pin.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --experimental-strip-types --test --test-name-pattern "missing board|board id|missing repository|without the App|pin that is not|factory repository|renamed board wins" test/registry.test.ts`

Expected: FAIL. Evidence is not checked yet, so these files still accept.

- [ ] **Step 3: Implement evidence checks in `acceptProject`**

After the file checks, apply `board_missing`, `board_id_mismatch`, `repo_missing`, `app_not_installed`, `pin_mismatch`, then `factory_repo`. `expected` is `` `${settings.owner}/${evidence.board.name}` ``. The accepted `boardName` is `evidence.board.name`.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --experimental-strip-types --test test/registry.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/registry/project.ts test/registry.test.ts
git commit -m "feat: refuse a project the evidence does not support"
```

---

### Task 4: Check the claim-time pin

**Files:**
- Modify: `src/registry/project.ts`
- Modify: `test/registry.test.ts`

**Interfaces:**
- Consumes: `Settings["owner"]` and the pinned `repo` string from an accepted project
- Produces: `checkClaimPin(pinnedRepo: string, board: Board | null, owner: string): ClaimResult`

- [ ] **Step 1: Write the failing tests**

```ts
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
```

The accepted claim passes a different board id on purpose. Claim does not re-check the id.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --experimental-strip-types --test --test-name-pattern "claim" test/registry.test.ts`

Expected: FAIL. `checkClaimPin` does not yet return these refusals.

- [ ] **Step 3: Implement `checkClaimPin`**

Return `board_missing` when `board` is null. Return `pin_mismatch` when `pinnedRepo !== `${owner}/${board.name}``. Otherwise return `{ ok: true }`. Do not read the project file.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --experimental-strip-types --test test/registry.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/registry/project.ts test/registry.test.ts
git commit -m "feat: check the claim-time repository pin"
```

---

### Task 5: Refuse a plan that is missing a section or repeats one

**Files:**
- Modify: `src/registry/plan.ts`
- Modify: `test/registry.test.ts`

**Interfaces:**
- Consumes: `parsePlan` from Task 1
- Produces: the same function, now returning `missing_section` or `duplicate_section`

- [ ] **Step 1: Write the failing tests**

```ts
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
```

`missing_section.sections` uses this order and no other: `PRD`, `Architecture`, `Done when`, `Allowed paths`. A duplicate is returned alone, even when other sections are absent. `#` through `######` all open a section. A heading whose text is not one of the four exact titles does not.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --experimental-strip-types --test --test-name-pattern "blank section|exact title|repeated heading|kept as text" test/registry.test.ts`

Expected: FAIL. Task 1's parser accepts only the fixture's four `#` headings.

- [ ] **Step 3: Implement the heading scan in `parsePlan`**

A section heading is a line matching `/^#{1,6} (.+)$/` whose captured text is exactly one of the four titles. Anything else, including a preamble and a `### Note`, stays in the current body. On a second occurrence of a title, return `duplicate_section` for that title and stop. After the scan, return `missing_section` for every title that is absent or whose body trims to `""`, in the order above. Trim only the ends of a present body.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --experimental-strip-types --test test/registry.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/registry/plan.ts test/registry.test.ts
git commit -m "feat: refuse a plan with a missing or duplicate section"
```
