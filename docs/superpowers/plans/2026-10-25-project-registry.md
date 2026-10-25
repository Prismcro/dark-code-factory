# Project Registry Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Resolve a ShopUp `board_id` to `{owner}/{board name}` and store that project with the merge switch off.

**Architecture:** A pure function turns a board name and the factory's GitHub owner into a repository address, or a typed refusal. A ShopUp client loads `GET /api/v1/boards/{board}` and passes only `name` into that function. An in-memory store records the project row the later claim step will write. This plan does not poll ShopUp, claim tickets, or call GitHub.

**Tech Stack:** TypeScript on Node 22 (`node --experimental-strip-types --test`). No runtime dependencies.

**Spec:** `docs/superpowers/specs/2026-10-25-dcf-control-plane-design.md`

This is plan 1 of 6. Plans for machine state, the plan dialog, Actions, the merge switch, and lessons are separate and are not written here.

## Global Constraints

- The repository name is the `name` of the board returned by `GET /api/v1/boards/{board}`.
- The task points at that board with `board_id`.
- The board's `repo` field is not the routing key.
- The GitHub owner is one factory setting. The repository address is `{owner}/{board name}`.
- Project fields are board id, board name, `owner/name`, merge switch, and token cap.
- The merge switch defaults to off.
- A project with no cap configured uses 200,000 tokens.
- One organization. The owner value is configuration, not a per-board lookup.

## Review Focus

- A board payload whose `repo` is `other/elsewhere` and whose `name` is `dark-code-factory` still resolves to `{owner}/dark-code-factory`. Pinned in Task 2.
- A board name containing `/`, `..`, or an empty string is refused and no repository address is returned. Pinned in Task 1.
- `GET /api/v1/boards/{board}` answering 404 resolves as `board_not_found` and writes no project. Pinned in Task 2.
- Saving a project twice updates the board name and does not turn a merge switch back off. Pinned in Task 3.
- An owner setting of `acme/extra` is refused before a repository address is built. Pinned in Task 1.

---

### Task 1: Resolve a board name

**Files:**
- Create: `package.json`
- Create: `src/project/types.ts`
- Create: `src/project/resolve.ts`
- Test: `test/resolve.test.ts`

**Interfaces:**
- Consumes: nothing
- Produces:
  - `BoardName = { name: string }`
  - `ResolvedRepo = { boardId: number; boardName: string; repo: string }`
  - `ResolveError = { code: "board_not_found"; boardId: number } | { code: "board_name_illegal"; boardId: number; name: string } | { code: "owner_illegal"; owner: string }`
  - `ResolveResult = { ok: true; repo: ResolvedRepo } | { ok: false; error: ResolveError }`
  - `resolveBoard(board: BoardName | null, boardId: number, owner: string): ResolveResult`
  - A legal name matches `/^[A-Za-z0-9_.-]{1,100}$/` and is not `.` or `..`. The same rule applies to `owner`.

- [ ] **Step 1: Write the failing test**

```ts
import assert from "node:assert/strict"
import { test } from "node:test"
import { resolveBoard } from "../src/project/resolve.ts"

test("board name plus owner is the repository address", () => {
  const result = resolveBoard({ name: "dark-code-factory" }, 84, "shopup-vip")
  assert.deepEqual(result, {
    ok: true,
    repo: { boardId: 84, boardName: "dark-code-factory", repo: "shopup-vip/dark-code-factory" },
  })
})

test("a missing board is board_not_found", () => {
  assert.deepEqual(resolveBoard(null, 84, "shopup-vip"), {
    ok: false,
    error: { code: "board_not_found", boardId: 84 },
  })
})

test("a slash, a dot-dot, or an empty board name is illegal", () => {
  for (const name of ["owner/repo", "..", "", "."]) {
    assert.deepEqual(resolveBoard({ name }, 84, "shopup-vip"), {
      ok: false,
      error: { code: "board_name_illegal", boardId: 84, name },
    })
  }
})

test("an owner that is not a single path segment is illegal", () => {
  assert.deepEqual(resolveBoard({ name: "dark-code-factory" }, 84, "acme/extra"), {
    ok: false,
    error: { code: "owner_illegal", owner: "acme/extra" },
  })
})

test("surrounding space is trimmed before the address is built", () => {
  assert.deepEqual(resolveBoard({ name: " dark-code-factory " }, 84, " shopup-vip "), {
    ok: true,
    repo: { boardId: 84, boardName: "dark-code-factory", repo: "shopup-vip/dark-code-factory" },
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --experimental-strip-types --test test/resolve.test.ts`
Expected: FAIL, cannot find module `../src/project/resolve.ts`

- [ ] **Step 3: Add the package and implement `resolveBoard`**

`package.json` is `"type": "module"`, `"private": true`, with `"test": "node --experimental-strip-types --test test/*.test.ts"`.

Put the types in `src/project/types.ts`. `src/project/resolve.ts` exports `resolveBoard` and re-exports those types. Trim the board name and the owner before the legal-name check. On success, `repo` is `${owner}/${boardName}` using the trimmed values, and `boardName` is the trimmed name.

- [ ] **Step 4: Run the test to verify it passes**

Run: `node --experimental-strip-types --test test/resolve.test.ts`
Expected: PASS, 5 tests

- [ ] **Step 5: Commit**

```bash
git add package.json src/project/types.ts src/project/resolve.ts test/resolve.test.ts
git commit -m "feat: resolve a board name to owner/name"
```

### Task 2: Load the board and ignore its repo field

**Files:**
- Create: `src/shopup/boards.ts`
- Create: `src/project/resolve-project.ts`
- Test: `test/shopup-boards.test.ts`

**Interfaces:**
- Consumes: `resolveBoard`, `ResolveResult` from Task 1
- Produces:
  - `BoardClient = { getBoard(boardId: number): Promise<BoardName | null> }`
  - `shopupBoardClient(baseUrl: string, token: string, fetchImpl?: typeof fetch): BoardClient`
  - `resolveProject(boardId: number, owner: string, boards: BoardClient): Promise<ResolveResult>`
  - `getBoard` requests `GET ${baseUrl}/api/v1/boards/${boardId}` with `Authorization: Bearer ${token}` and `Accept: application/json`. 404 returns null. Any other non-2xx throws. A 2xx body yields `{ name: body.name }` and drops every other field, including `repo`.

- [ ] **Step 1: Write the failing test**

```ts
import assert from "node:assert/strict"
import { test } from "node:test"
import { resolveProject } from "../src/project/resolve-project.ts"
import { shopupBoardClient } from "../src/shopup/boards.ts"

test("the client uses name and drops a conflicting repo field", async () => {
  const seen: string[] = []
  const fetchImpl: typeof fetch = async (input, init) => {
    seen.push(String(input), String((init?.headers as Record<string, string>).Authorization))
    return new Response(JSON.stringify({ id: 84, name: "dark-code-factory", repo: "other/elsewhere" }), { status: 200 })
  }
  const boards = shopupBoardClient("https://tasks.example", "secret-token", fetchImpl)
  const result = await resolveProject(84, "shopup-vip", boards)
  assert.deepEqual(result, {
    ok: true,
    repo: { boardId: 84, boardName: "dark-code-factory", repo: "shopup-vip/dark-code-factory" },
  })
  assert.deepEqual(seen, ["https://tasks.example/api/v1/boards/84", "Bearer secret-token"])
})

test("a 404 is board_not_found and does not throw", async () => {
  const fetchImpl: typeof fetch = async () => new Response("", { status: 404 })
  const boards = shopupBoardClient("https://tasks.example", "secret-token", fetchImpl)
  assert.deepEqual(await resolveProject(84, "shopup-vip", boards), {
    ok: false,
    error: { code: "board_not_found", boardId: 84 },
  })
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --experimental-strip-types --test test/shopup-boards.test.ts`
Expected: FAIL, cannot find module `../src/shopup/boards.ts`

- [ ] **Step 3: Implement `shopupBoardClient` and `resolveProject`**

`resolveProject` calls `boards.getBoard(boardId)` and returns `resolveBoard(board, boardId, owner)`. `shopupBoardClient` follows the request and response rules in this task's Interfaces block. Strip one trailing slash from `baseUrl` before joining the path.

- [ ] **Step 4: Run the test to verify it passes**

Run: `node --experimental-strip-types --test test/shopup-boards.test.ts`
Expected: PASS, 2 tests

- [ ] **Step 5: Commit**

```bash
git add src/shopup/boards.ts src/project/resolve-project.ts test/shopup-boards.test.ts
git commit -m "feat: load a ShopUp board by id and resolve its name"
```

### Task 3: Remember the project without resetting its switch

**Files:**
- Create: `src/project/store.ts`
- Create: `src/project/memory-store.ts`
- Test: `test/memory-store.test.ts`

**Interfaces:**
- Consumes: the `boardId`, `boardName`, and `repo` strings Task 1 returns. Do not import the store from the resolver.
- Produces:
  - `DEFAULT_TOKEN_CAP = 200_000`
  - `Project = { boardId: number; boardName: string; repo: string; mergeSwitch: boolean; tokenCap: number }`
  - `ProjectStore = { getByBoardId(boardId: number): Promise<Project | null>; upsert(input: UpsertProject): Promise<Project> }`
  - `UpsertProject = { boardId: number; boardName: string; repo: string; mergeSwitch?: boolean; tokenCap?: number }`
  - `memoryProjectStore(): ProjectStore`
  - Insert with `mergeSwitch` omitted stores `false`. Insert with `tokenCap` omitted stores `200_000`. A later upsert that omits either field keeps the stored value. A later upsert always replaces `boardName` and `repo`.

- [ ] **Step 1: Write the failing test**

```ts
import assert from "node:assert/strict"
import { test } from "node:test"
import { memoryProjectStore } from "../src/project/memory-store.ts"

test("the first save defaults the switch off and the cap to 200000", async () => {
  const store = memoryProjectStore()
  const saved = await store.upsert({
    boardId: 84,
    boardName: "dark-code-factory",
    repo: "shopup-vip/dark-code-factory",
  })
  assert.equal(saved.mergeSwitch, false)
  assert.equal(saved.tokenCap, 200_000)
})

test("a second save keeps an enabled switch and updates the name", async () => {
  const store = memoryProjectStore()
  await store.upsert({
    boardId: 84,
    boardName: "dark-code-factory",
    repo: "shopup-vip/dark-code-factory",
    mergeSwitch: true,
    tokenCap: 50_000,
  })
  const saved = await store.upsert({
    boardId: 84,
    boardName: "dark-code-factory-renamed",
    repo: "shopup-vip/dark-code-factory-renamed",
  })
  assert.equal(saved.mergeSwitch, true)
  assert.equal(saved.tokenCap, 50_000)
  assert.equal(saved.boardName, "dark-code-factory-renamed")
  assert.equal(saved.repo, "shopup-vip/dark-code-factory-renamed")
  assert.deepEqual(await store.getByBoardId(84), saved)
  assert.equal(await store.getByBoardId(85), null)
})
```

- [ ] **Step 2: Run the test to verify it fails**

Run: `node --experimental-strip-types --test test/memory-store.test.ts`
Expected: FAIL, cannot find module `../src/project/memory-store.ts`

- [ ] **Step 3: Implement `memoryProjectStore`**

Keep rows in a `Map` keyed by `boardId`. Apply the insert and update rules in this task's Interfaces block. Return the stored object, not the caller's input.

- [ ] **Step 4: Run the test to verify it passes**

Run: `node --experimental-strip-types --test test/memory-store.test.ts test/resolve.test.ts test/shopup-boards.test.ts`
Expected: PASS, 9 tests

- [ ] **Step 5: Commit**

```bash
git add src/project/store.ts src/project/memory-store.ts test/memory-store.test.ts
git commit -m "feat: store a project without resetting its merge switch"
```
