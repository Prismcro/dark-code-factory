# Claim decision

Date: 2026-10-31

Status: approved

Parent: [2026-10-25-dcf-control-plane-design.md](2026-10-25-dcf-control-plane-design.md) (approved). If they disagree, the parent wins. Drawings: [docs/ARCHITECTURE.md](../../ARCHITECTURE.md) sheets 04, 05, 08, and 17. The registry contract this function calls: [2026-10-31-registry-contract-design.md](2026-10-31-registry-contract-design.md).

## Intent

Decide the next legal move for a claim, including a row stuck in CLAIMED or DISPATCHED. One pure function. The caller polls ShopUp, inserts or deletes the run row, writes the column, and dispatches the workflow. This slice does the deciding. It does not talk to ShopUp, GitHub, or Supabase.

## Goals

- Turn the situation the caller has right now into one move: ignore, claim, release, return to ARCHITECTURE, escalate, or dispatch.
- Use the sheet 08 order. The first match wins.
- Treat a stuck CLAIMED row as the same checks that run after the lock exists.
- Re-dispatch a DISPATCHED row whose job has never bound. Leave a DISPATCHED row whose job has bound for the later liveness sweep.
- Name a missing or unreadable handoff as its own reason. A plan that is short a section, or that repeats one, stays a different reason.

## Non-goals

- The poll, the cron interval, fan-out per ticket, and the heartbeat timeout.
- Inserting, deleting, or updating the run row. The caller does that from the move.
- ShopUp writes, the status-change note, the lesson paragraph, gzip, and storage.
- Reading the repository's default branch. The caller does that when it performs a dispatch.
- The liveness sweep for a job that has bound (INV7), and a person moving an In Progress ticket (T22).
- Build stages, the publish job, and merge.
- Parsing plan markdown. The caller passes the outcome of `parsePlan`, or the fact that the handoff could not be opened.
- Re-running `acceptProject`. Registration already happened. This function only re-checks the pin.

## Anti-goals

- A check that opens a network connection or reads a secret.
- A second function for stuck rows.
- Treating a missing or unreadable handoff as a missing plan section.
- Dispatching again when a job has already bound.

## Constraints

- The lock is the caller's insert of a run row under the unique constraint. This function returns `claim` or, when that insert lost, `release`. It does not insert.
- A project is registered, never discovered. An unregistered board is not a build target.
- At claim, the current board name is compared to the pinned repository through `checkClaimPin`. A mismatch spends nothing.
- A claim-time handoff failure spends one architecture return when a return is left. Three returns per ticket, never reset. The fourth failure escalates and spends nothing.
- ShopUp stays on Ready to Build until the first dispatch. The move says when to set In Progress.
- Required plan sections stay `PRD`, `Architecture`, `Done when`, and `Allowed paths`.

## Approaches

Two shapes were considered.

**One function, first match wins.** `decideClaim` takes the situation and walks the sheet 08 order. Same shape as `acceptProject`.

**A table keyed by the row.** The same moves, written as rows beside the sheet. Two rows can match, and the winner is still table order.

**Chosen: one function.** The claim order is a fixed sequence with one winner.

## Situation

The caller fills this in from what it already fetched. The function only reads it.

- **Registered.** `{ repo }` for the pinned `owner/name`, or absent when the board is not registered.
- **Row.** No row, with the lock still open or already lost. A CLAIMED row. A DISPATCHED row, with whether a job has bound.
- **Column.** `ready_to_build`, or `other` for every remaining ShopUp column.
- **Board.** `{ id, name }` or absent. The id is not read. The name is for the pin check.
- **Owner.** The factory owner `checkClaimPin` already takes.
- **Handoff.** One of: ok, unavailable (missing or will not open), missing a section (the section names from `parsePlan`), or a duplicate section (the section name from `parsePlan`).
- **Architecture returns used.** How many this ticket has already spent.
- **Unadvanceable.** The caller could not finish the advance, and the caller's time limit has passed. The length of that limit is the live sweep's. This function only sees the flag.

`decideClaim` calls `checkClaimPin(registered.repo, board, owner)` when the order reaches the pin. It does not call `parsePlan`.

## Moves

Each move is the whole instruction. The caller does that and nothing more.

| Move | Caller does |
| --- | --- |
| `ignore` | Nothing. |
| `claim` | Insert a run row in CLAIMED. |
| `release` with `deleteRow` false | Nothing. The insert lost, and this caller holds no row. |
| `release` with `deleteRow` true | Delete the row. Leave the ShopUp column as it is. |
| `return_to_architecture` | Delete the row, set ARCHITECTURE, spend one architecture return, write a lesson, and put the fault on the status-change note. |
| `escalate` | Delete the row, set ESCALATED, spend nothing, and put the fault on the status-change note. No lesson. |
| `dispatch` with `setInProgress` true | Set ShopUp to In Progress, set the row to DISPATCHED, read the default branch, and dispatch the workflow. |
| `dispatch` with `setInProgress` false | Dispatch the workflow again. Leave the column and the row. |

The function does not return the run id, the repository, the base branch, or the handoff path. The caller already has those. **Call:** lesson text is out of this slice. A missing or repeated section still carries its section names, and it also carries the lesson category for each name, in that same order: `PRD` is `missing-prd` or `duplicate-prd`, `Architecture` is `missing-architecture` or `duplicate-architecture`, `Done when` is `missing-done-when` or `duplicate-done-when`, and `Allowed paths` is `missing-allowed-paths` or `duplicate-allowed-paths`. `contradictory-architecture` stays a later review category. A title outside those four throws.

## Order

The first match wins. Later facts are not read.

### No row

1. Registered is absent → `ignore`.
2. The lock is lost → `release`, `deleteRow` false.
3. The column is not Ready to Build → `ignore`.
4. `claim`.

The pin, the handoff, and `unadvanceable` are not read. **Call:** the pin is checked only after the row exists, because the drawing inserts the lock before it re-fetches the board.

### CLAIMED

1. `unadvanceable` → `release`, `deleteRow` true.
2. Registered is absent → `release`, `deleteRow` true.
3. The column is not Ready to Build → `release`, `deleteRow` true.
4. `checkClaimPin` returns `board_missing` or `pin_mismatch` → `escalate` with that refusal. **Call:** a missing board escalates the same way a renamed board does. Both refuse the build, and both delete the row.
5. The handoff is not ok, and `architectureReturnsUsed` is an integer from 0 through 2 → `return_to_architecture` with that fault.
6. The handoff is not ok → `escalate` with that fault. A negative count, a fraction, and any count of 3 or more escalate.
7. `dispatch`, `setInProgress` true.

Handoff faults are `handoff_unavailable`, `missing_section` (the section names and their lesson categories), and `duplicate_section` (the section name and its lesson category). **Call:** a repeated heading is its own fault because `parsePlan` already stops there, and it is neither a missing file nor a blank section.

### DISPATCHED

1. A job has bound → `ignore`.
2. Registered is absent → `release`, `deleteRow` true.
3. `unadvanceable` → `release`, `deleteRow` true.
4. `dispatch`, `setInProgress` false.

The column, the pin, and the handoff are not read. **Call:** re-dispatch does not re-validate the plan. The drawing's DISPATCHED recovery only asks whether a job bound.

A bound job stays `ignore` even when `unadvanceable` is set, so this function does not delete a row the liveness sweep owns. A row status other than `none`, `claimed`, or `dispatched` throws.

## Left to the builder

- The TypeScript names of the situation and the move, as long as the moves, faults, and `deleteRow` / `setInProgress` flags stay as specified.
- Where the source file lives. **Call:** `src/registry/claim.ts`, with the new types in `src/registry/types.ts` and the tests in `test/registry.test.ts`, beside the registry contract. Same test command as that contract.

## Test bar

Fixtures cover each move. They pin the order: a lost lock releases even when the column has moved, an unregistered board with a lost lock is ignored, a moved card releases even when the pin would mismatch, a pin mismatch escalates even when the handoff is bad, two architecture returns still return to ARCHITECTURE and the third used return escalates, a negative or fractional count escalates, a missing file and an unreadable file are both `handoff_unavailable`, a short plan carries its section names and the lesson category for each, an unbound DISPATCHED row dispatches again even when the handoff is bad, a bound DISPATCHED row is ignored even when `unadvanceable` is set, a good handoff still dispatches when the return budget is spent, and a row status outside the three throws.
