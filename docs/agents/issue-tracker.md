# Issue tracker: ShopUp

Issues and tickets for this repo live on the ShopUp task manager, board `dark-code-factory` (board id 103, workspace id 7, "AI R&D").

## Conventions

- **Create a ticket**: `create_task` on board 103. Use `parent_id` only if the tracker supports it; until it does, create flat tickets and name each `Slice n: <goal>`, with the description starting `Parent: #<id>`.
- **Read a ticket**: `find_tasks_by_name` on board 103, or the task URL `https://tasks.shopup.vip/boards/103?task=<id>`.
- **Comment**: `add_comment` on the task.
- **Change status**: `update_task` with `status_id`, plus an `add_comment` saying what changed and why.
- **Dependencies**: ShopUp has no native blocking links. Each ticket carries a `Blocked by:` line in its description, listing the ticket ids that gate it, or `None (can start immediately)`.
- **Description**: open with the plain-words block (`<h3>In plain words</h3>`, then Problem / Solution / Done when), then a rule, then the technical detail.
- **Triage label**: ShopUp has no labels. Record the triage role in the description's first line, using the strings in [triage-labels.md](triage-labels.md).

## When a skill says "publish to the issue tracker"

Create one ShopUp ticket per item, in dependency order (blockers first), each with its `Blocked by:` line. Print the task URL in the reply.

## When a skill says "fetch the relevant ticket"

Read the ticket with `find_tasks_by_name` (or open its URL) and use its description and comments.

## Not used

The GitHub `gh` CLI does not apply: this repo has no git remote.
