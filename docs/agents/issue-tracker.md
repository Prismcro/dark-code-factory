# Issue tracker (ShopUp-only)

**Revert (2026-12-19):** GitHub Issues are no longer the agent pickup queue. ShopUp board `dark-code-factory` (id **103**, workspace **7**, “AI R&D”) is the sole intake and pickup surface for factory work. First-build gaps: [reports/shopup-first-build-gap-analysis.md](../../reports/shopup-first-build-gap-analysis.md). Design: [docs/superpowers/specs/2026-12-19-shopup-only-factory-design.md](../superpowers/specs/2026-12-19-shopup-only-factory-design.md).

Product control-plane design: ShopUp is the board; GitHub is code review and build execution. See parent [2026-10-25-dcf-control-plane-design.md](../superpowers/specs/2026-10-25-dcf-control-plane-design.md).

## ShopUp (pickup + backlog)

- **Board:** https://tasks.shopup.vip/boards/103 (`dark-code-factory`).
- **Create a ticket:** ShopUp MCP `create_task` on board 103. Use `parent_id` only when supported; otherwise create flat tickets named `Slice n: <goal>` with `Parent: #<id>` in the description.
- **Read a ticket:** `find_tasks_by_name` on board 103, or the task URL `https://tasks.shopup.vip/boards/103?task=<id>`.
- **Comment:** `add_comment` on the task.
- **Change status:** `update_task` with `status_id`, plus an `add_comment` explaining the change.
- **Dependencies:** no native blocking links. Each ticket carries a `Blocked by:` line in its description (ShopUp task ids), or `None (can start immediately)`.
- **Description shape:** open with plain words (`<h3>In plain words</h3>`, then Problem / Solution / Done when), then a rule, then technical detail. Record triage as the first line: `Triage: …` per [triage-labels.md](triage-labels.md).
- **Agent pickup:** tasks with `Triage: ready-for-agent` on board 103 that are ready for work on this repository.

## Product build trigger (not the same as pickup)

Registered **product** boards use ShopUp column **Ready to Build** as the build trigger contract (`decideClaim` in `src/registry/claim.ts`). Board 103 is the factory backlog; being `ready-for-agent` on 103 does **not** imply a registered target or a live build. See the gap report for wiring still missing in `infra/worker.js`.

## Historical trial

The December 2025 GitHub Issues narrow trial is documented but retired: [2026-12-15-github-issues-narrow-trial-design.md](../superpowers/specs/2026-12-15-github-issues-narrow-trial-design.md). Remote Issues and labels were left in place; no repo automation drives them anymore.