# Triage labels

The skills speak in terms of five canonical triage roles. On ShopUp they are **description markers**, not board columns and not the product **Ready to Build** status.

| Canonical role    | ShopUp marker            | Meaning                                  |
| ----------------- | ------------------------ | ---------------------------------------- |
| `needs-triage`    | `Triage: needs-triage`   | Maintainer needs to evaluate this ticket |
| `needs-info`      | `Triage: needs-info`     | Waiting on reporter for more information |
| `ready-for-agent` | `Triage: ready-for-agent`| Fully specified, ready for an AFK agent  |
| `ready-for-human` | `Triage: ready-for-human`| Requires human implementation          |
| `wontfix`         | `Triage: wontfix`        | Will not be actioned                     |

## Where they live

- **ShopUp** board 103: first line of the ticket description, for example `Triage: ready-for-agent`. Change the line when the role changes.
- **Ready to Build** is a separate ShopUp **column** on registered product boards; it gates the future claim/dispatch loop, not agent triage on board 103.

See [issue-tracker.md](issue-tracker.md).