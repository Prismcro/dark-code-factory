# Triage labels

The skills speak in terms of five canonical triage roles. This file maps those roles to the label strings used for triage in this repo.

| Canonical role    | Label string       | Meaning                                  |
| ----------------- | ------------------ | ---------------------------------------- |
| `needs-triage`    | `needs-triage`     | Maintainer needs to evaluate this issue  |
| `needs-info`      | `needs-info`       | Waiting on reporter for more information |
| `ready-for-agent` | `ready-for-agent`  | Fully specified, ready for an AFK agent  |
| `ready-for-human` | `ready-for-human`  | Requires human implementation            |
| `wontfix`         | `wontfix`           | Will not be actioned                     |

## Where they live

- **GitHub Issues** (this-repo agent queue): apply the strings as **real repository labels**. Change triage by changing labels (`gh issue edit … --add-label` / `--remove-label`).
- **ShopUp** (product backlog): the board has no label field. Record the role as the first line of the ticket description, for example `Triage: ready-for-agent`, and change that line when the role changes.

See [issue-tracker.md](issue-tracker.md) for which surface agents pick up from.
