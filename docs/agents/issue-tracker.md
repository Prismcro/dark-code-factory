# Issue tracker (dual surface)

Trial design: [docs/superpowers/specs/2026-12-15-github-issues-narrow-trial-design.md](../superpowers/specs/2026-12-15-github-issues-narrow-trial-design.md).

This repo uses **two** surfaces. Do not mix them for agent pickup.

| Surface | Role |
| --- | --- |
| **GitHub Issues** (`Prismcro/dark-code-factory`) | Development driver for work *on this factory repository*. Agent pickup queue. |
| **ShopUp** board `dark-code-factory` (id **103**, workspace **7**, "AI R&D") | Product intake shape and product-shaped backlog. Future Worker claim polls Ready to Build here. |

Product control-plane design is unchanged: ShopUp is the board; GitHub is the code review (and later build) surface. See parent [2026-10-25-dcf-control-plane-design.md](../superpowers/specs/2026-10-25-dcf-control-plane-design.md).

## GitHub Issues (this-repo agent work)

Remote: `https://github.com/Prismcro/dark-code-factory.git`. Use the `gh` CLI.

- **Create**: `gh issue create` with a triage label from [triage-labels.md](triage-labels.md). Prefer real labels (`ready-for-agent`, etc.).
- **List ready work**: `gh issue list --label ready-for-agent`.
- **Comment / close**: `gh issue comment`, `gh issue close`.
- **Dependencies**: put a `Blocked by: #<n>` line in the body (GitHub issue numbers). Do not rely on `gh issue edit --blocked-by` — this CLI may not expose that flag; body lines are the convention for this trial.
- **Mirror link**: if a ShopUp twin exists, put `ShopUp: https://tasks.shopup.vip/boards/103?task=<id>` in the Issue body.

Agents implementing factory-repo code pick Issues here, not ShopUp tasks, unless the human says otherwise.

## ShopUp (product backlog / intake)

- **Create a ticket**: `create_task` on board 103. Use `parent_id` only if the tracker supports it; until it does, create flat tickets and name each `Slice n: <goal>`, with the description starting `Parent: #<id>`.
- **Read a ticket**: `find_tasks_by_name` on board 103, or the task URL `https://tasks.shopup.vip/boards/103?task=<id>`.
- **Comment**: `add_comment` on the task.
- **Change status**: `update_task` with `status_id`, plus an `add_comment` saying what changed and why.
- **Dependencies**: ShopUp has no native blocking links. Each ticket carries a `Blocked by:` line in its description, listing the ticket ids that gate it, or `None (can start immediately)`.
- **Description**: open with the plain-words block (`<h3>In plain words</h3>`, then Problem / Solution / Done when), then a rule, then the technical detail.
- **Triage**: ShopUp has no label field. Record the role as the first line of the description (`Triage: …`) per [triage-labels.md](triage-labels.md).
- **Mirror link**: when a GitHub Issue twin exists, comment the Issue URL on the ShopUp task (agent pickup for this-repo work is on GitHub during the trial).

## Publishing

- **This-repo development**: create the GitHub Issue first (with triage label). If it must also appear on the product board, create or update the ShopUp mirror and cross-link both ways.
- **Product-shaped backlog**: create the ShopUp ticket; mirror to a GitHub Issue when agents should pick it up during the trial.

## Fetching work

- Agent AFK pickup: GitHub Issues with `ready-for-agent`.
- Product / claim context: ShopUp task by id or `find_tasks_by_name`.

## Demo harness (automatic)

When an Issue on this factory repo is labeled `ready-for-agent`, the **issue-driven demo harness** may run (Actions workflow `demo-ready-for-agent`): writer → PR on `dcf-demo-target` → clean-context review → up to two rework rounds → handoff for human merge. Spec: [../superpowers/specs/2026-12-15-issue-driven-demo-harness-design.md](../superpowers/specs/2026-12-15-issue-driven-demo-harness-design.md). Operator setup: [../demo-target.md](../demo-target.md).

This does **not** replace ShopUp product claim. Keep Issues at `needs-triage` until the plan body is ready; the label is the signature.
