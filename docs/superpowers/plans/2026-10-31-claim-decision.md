# Claim Decision Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Decide the one next move for a claim, including a row stuck in CLAIMED or DISPATCHED, from caller-supplied evidence.

**Architecture:** One pure function, `decideClaim`, in the registry module. It walks the sheet 08 order and returns on the first match. It calls `checkClaimPin` when that order reaches the pin. It does not call `parsePlan`, and it does not touch ShopUp, GitHub, or Supabase.

**Tech Stack:** TypeScript on Node `>=22`, run with `node --experimental-strip-types --test`. No new dependency.

**Spec:** `docs/superpowers/specs/2026-10-31-claim-decision-design.md`

## Global Constraints

- The lock is the caller's insert of a run row under the unique constraint. This function returns `claim` or, when that insert lost, `release`. It does not insert.
- A project is registered, never discovered. An unregistered board is not a build target.
- At claim, the current board name is compared to the pinned repository through `checkClaimPin`. A mismatch spends nothing.
- A claim-time handoff failure spends one architecture return when a return is left. Three returns per ticket, never reset. The fourth failure escalates and spends nothing.
- ShopUp stays on Ready to Build until the first dispatch. The move says when to set In Progress.
- Required plan sections stay `PRD`, `Architecture`, `Done when`, and `Allowed paths`.
- One function. No network, no secret, and no second function for stuck rows.
- A missing or unreadable handoff is `handoff_unavailable`. It is not a missing section.
- A job that has already bound is `ignore`. This function does not dispatch it again.

## Review Focus

- An open lock still returns `claim` when the board name would mismatch and the handoff is unavailable. The pin and the handoff are read only after the row exists. Pinned in Task 1.
- A lost lock returns `release` with `deleteRow` false even when the column has moved. A moved column with the lock still open returns `ignore`. Pinned in Task 2.
- A moved card on a CLAIMED row returns `release` even when the pin would mismatch. Pinned in Task 3.
- `architectureReturnsUsed` of 2 still returns to ARCHITECTURE, and 3 escalates. Section names are copied in the order given. Pinned in Task 4.
- A bound job stays `ignore` even when `unadvanceable` is set. An unbound DISPATCHED row dispatches again even when the column has moved and the handoff is bad. Pinned in Task 5.

## File structure

- `src/registry/types.ts` — add the situation, the handoff view, and the move.
- `src/registry/claim.ts` — `decideClaim`.
- `test/fixture.ts` — `claimSituation`, the ready-to-claim baseline.
- `test/registry.test.ts` — every assertion in this plan.

`decideClaim` imports `checkClaimPin` from `./project.ts`. The board id is never compared. A return is left only when `architectureReturnsUsed` is an integer from 0 through 2. Handoff section names are copied through in the order given, and each name also carries its lesson category (`missing-done-when`, `missing-prd`, and the matching `duplicate-*` names).

---

### Task 1: Claim a ready ticket and dispatch a good handoff

**Files:**
- Modify: `src/registry/types.ts`
- Create: `src/registry/claim.ts`
- Modify: `test/fixture.ts`
- Modify: `test/registry.test.ts`

**Interfaces:**
- Consumes: `checkClaimPin(pinnedRepo: string, board: Board | null, owner: string): ClaimResult` from `src/registry/project.ts`. `Board` is `{ id: string; name: string }`.
- Produces:
  - `decideClaim(situation: ClaimSituation): ClaimMove`
  - `ClaimSituation = { registered: { repo: string } | null; row: ClaimRow; column: "ready_to_build" | "other"; board: Board | null; owner: string; handoff: HandoffView; architectureReturnsUsed: number; unadvanceable: boolean }`
  - `ClaimRow = { status: "none"; lock: "open" | "lost" } | { status: "claimed" } | { status: "dispatched"; jobBound: boolean }`
  - `HandoffView = { status: "ok" } | { status: "unavailable" } | { status: "missing_section"; sections: string[] } | { status: "duplicate_section"; section: string }`
  - `HandoffFault = { code: "handoff_unavailable" } | { code: "missing_section"; sections: string[]; categories: Array<"missing-prd" | "missing-architecture" | "missing-done-when" | "missing-allowed-paths"> } | { code: "duplicate_section"; section: string; category: "duplicate-prd" | "duplicate-architecture" | "duplicate-done-when" | "duplicate-allowed-paths" }`
  - `ClaimMove = { move: "ignore" } | { move: "claim" } | { move: "release"; deleteRow: boolean } | { move: "return_to_architecture"; fault: HandoffFault } | { move: "escalate"; fault: { code: "board_missing" } | { code: "pin_mismatch"; repo: string; expected: string } | HandoffFault } | { move: "dispatch"; setInProgress: boolean }`

- [ ] **Step 1: Write the failing test**

Add `claimSituation` to `test/fixture.ts`, typed as `ClaimSituation`. Import that type from `../src/registry/types.ts`. In `test/registry.test.ts`, import `decideClaim` from `../src/registry/claim.ts` and `claimSituation` from `./fixture.ts`.

```ts
export const claimSituation: ClaimSituation = {
  registered: { repo: "shopup-vip/widget" },
  row: { status: "none", lock: "open" },
  column: "ready_to_build",
  board: { id: "84", name: "widget" },
  owner: settings.owner,
  handoff: { status: "ok" },
  architectureReturnsUsed: 0,
  unadvanceable: false,
}
```

```ts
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
```

The board id is `999` on purpose. Claim does not re-check the id. `checkClaimPin` only compares `shopup-vip/widget` to the pinned repo.

```ts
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
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --experimental-strip-types --test --test-name-pattern "open lock on a ready ticket|good handoff dispatches|open lock is a claim even" test/registry.test.ts`

Expected: FAIL because `../src/registry/claim.ts` does not exist.

- [ ] **Step 3: Implement `decideClaim(situation: ClaimSituation): ClaimMove`**

Add the types from this task's Interfaces to `src/registry/types.ts`. Create `src/registry/claim.ts`.

Return `{ move: "claim" }` when the row status is `none`, the lock is `open`, `registered` is present, and the column is `ready_to_build`. Do not read the board name, the handoff, or `unadvanceable` on that path. Return `{ move: "dispatch", setInProgress: true }` when the row status is `claimed`, `registered` is present, `checkClaimPin(situation.registered.repo, situation.board, situation.owner)` returns ok, and the handoff status is `ok`. When `registered` is null, do not read `registered.repo`. Throw `new Error("not implemented")` for every other situation. Later tasks replace that throw.

- [ ] **Step 4: Run the test to verify it passes**

Run: `node --experimental-strip-types --test test/registry.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/registry/types.ts src/registry/claim.ts test/fixture.ts test/registry.test.ts
git commit -m "feat: claim a ready ticket and dispatch a good handoff"
```

---

### Task 2: Ignore an unregistered ticket and release a lost lock

**Files:**
- Modify: `src/registry/claim.ts`
- Modify: `test/registry.test.ts`

**Interfaces:**
- Consumes: `decideClaim` and `claimSituation` from Task 1
- Produces: the same `decideClaim`. A row of status `none` now follows the no-row order.

- [ ] **Step 1: Write the failing tests**

```ts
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
```

The lost-lock case would be `ignore` if the column were checked first. The Task 1 open-lock test must still return `claim` after this order is added.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --experimental-strip-types --test --test-name-pattern "unregistered ticket with no row|lost lock|not Ready to Build" test/registry.test.ts`

Expected: FAIL. The Task 1 no-row path only claims the happy fixture, and these three situations throw.

- [ ] **Step 3: Implement the no-row order in `decideClaim`**

When `row.status` is `none`, return the first match: `registered === null` → `{ move: "ignore" }`; `lock === "lost"` → `{ move: "release", deleteRow: false }`; `column !== "ready_to_build"` → `{ move: "ignore" }`; otherwise `{ move: "claim" }`. Do not read the pin, the handoff, or `unadvanceable` on this path.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --experimental-strip-types --test test/registry.test.ts`

Expected: PASS, including the Task 1 tests.

- [ ] **Step 5: Commit**

```bash
git add src/registry/claim.ts test/registry.test.ts
git commit -m "feat: ignore an unregistered ticket and release a lost lock"
```

---

### Task 3: Release a claimed row the caller cannot advance

**Files:**
- Modify: `src/registry/claim.ts`
- Modify: `test/registry.test.ts`

**Interfaces:**
- Consumes: `decideClaim` from Task 2
- Produces: the same `decideClaim`. A CLAIMED row now releases before the Task 1 dispatch.

- [ ] **Step 1: Write the failing tests**

```ts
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
```

`unadvanceable` wins over the pin, so the move is `release` and not `escalate`. A moved card likewise releases instead of escalating. The unregistered claimed row deletes the row this caller holds.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --experimental-strip-types --test --test-name-pattern "unadvanceable claimed|unregistered board releases|moved card" test/registry.test.ts`

Expected: FAIL. Those situations still throw, or the pin mismatch escalates if the dispatch path was reached first.

- [ ] **Step 3: Implement the CLAIMED release checks**

At the start of the `claimed` branch, before `checkClaimPin` and before the Task 1 dispatch, return the first match: `unadvanceable` → `{ move: "release", deleteRow: true }`; `registered === null` → `{ move: "release", deleteRow: true }`; `column !== "ready_to_build"` → `{ move: "release", deleteRow: true }`. Leave the Task 1 dispatch behind those checks.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --experimental-strip-types --test test/registry.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/registry/claim.ts test/registry.test.ts
git commit -m "feat: release a claimed row the caller cannot advance"
```

---

### Task 4: Escalate a bad pin and return a bad handoff

**Files:**
- Modify: `src/registry/claim.ts`
- Modify: `test/registry.test.ts`

**Interfaces:**
- Consumes: `decideClaim` from Task 3, and `checkClaimPin`
- Produces: the same `decideClaim`. A CLAIMED row that is still advanceable now escalates, returns to ARCHITECTURE, or dispatches.

- [ ] **Step 1: Write the failing tests**

```ts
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
```

`missing_section` keeps `["Done when", "PRD"]` and the categories `["missing-done-when", "missing-prd"]` in that order. `unavailable` covers both a missing file and a file that will not open; the caller collapses those before this function. A pin mismatch escalates instead of returning to ARCHITECTURE. The third spent return escalates and does not spend another. A negative or fractional count escalates too.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --experimental-strip-types --test --test-name-pattern "missing board escalates|pin mismatch escalates|unreadable handoff|own faults|third escalates" test/registry.test.ts`

Expected: FAIL. The claimed path still dispatches a bad handoff, or throws once the pin fails.

- [ ] **Step 3: Implement the pin and handoff checks**

After the Task 3 releases, and only when `registered` is present: call `checkClaimPin(registered.repo, board, owner)`. On `board_missing` or `pin_mismatch`, return `{ move: "escalate", fault: refusal }` using that refusal's fields. When the handoff status is not `ok`, map it to a fault: `unavailable` → `{ code: "handoff_unavailable" }`; `missing_section` → `{ code: "missing_section", sections, categories }` with the same array and one category per title, in that order; `duplicate_section` → `{ code: "duplicate_section", section, category }`. The categories are `missing-prd`, `missing-architecture`, `missing-done-when`, `missing-allowed-paths`, and the `duplicate-*` forms of those four titles. If `architectureReturnsUsed` is an integer from 0 through 2, return `{ move: "return_to_architecture", fault }`. Otherwise return `{ move: "escalate", fault }`. Keep the Task 1 dispatch for a handoff whose status is `ok`, including when the count is already 3 or more.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --experimental-strip-types --test test/registry.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/registry/claim.ts test/registry.test.ts
git commit -m "feat: escalate a bad pin and return a bad handoff"
```

---

### Task 5: Dispatch again when no job has bound

**Files:**
- Modify: `src/registry/claim.ts`
- Modify: `test/registry.test.ts`

**Interfaces:**
- Consumes: `decideClaim` from Task 4
- Produces: the same `decideClaim`. A DISPATCHED row now returns `ignore`, `release`, or `dispatch`.

- [ ] **Step 1: Write the failing tests**

```ts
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
```

The bound job is `ignore` even though `registered` is null and `unadvanceable` is set. Those later checks would release the row. The unbound re-dispatch leaves `setInProgress` false and does not read the column, the pin, or the handoff.

- [ ] **Step 2: Run the tests to verify they fail**

Run: `node --experimental-strip-types --test --test-name-pattern "bound job|dispatched row on an unregistered|unadvanceable dispatched|dispatches again" test/registry.test.ts`

Expected: FAIL. A DISPATCHED row still throws.

- [ ] **Step 3: Implement the DISPATCHED order**

When `row.status` is `dispatched`, return the first match: `jobBound` → `{ move: "ignore" }`; `registered === null` → `{ move: "release", deleteRow: true }`; `unadvanceable` → `{ move: "release", deleteRow: true }`; otherwise `{ move: "dispatch", setInProgress: false }`. Do not read the column, the pin, or the handoff on this path. Remove the `not implemented` throw.

- [ ] **Step 4: Run the tests to verify they pass**

Run: `node --experimental-strip-types --test test/registry.test.ts`

Expected: PASS

- [ ] **Step 5: Commit**

```bash
git add src/registry/claim.ts test/registry.test.ts
git commit -m "feat: dispatch again when no job has bound"
```
