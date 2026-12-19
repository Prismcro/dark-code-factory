# GitHub Issues narrow trial (this-repo agent queue)

Date: 2026-12-15

Status: **superseded 2026-12-19** — trial ended; ShopUp-only rollback: [2026-12-19-shopup-only-factory-design.md](2026-12-19-shopup-only-factory-design.md).

Parent control plane: [2026-10-25-dcf-control-plane-design.md](2026-10-25-dcf-control-plane-design.md) (approved). Claim loop: [2026-11-16-claim-loop-design.md](2026-11-16-claim-loop-design.md). Agent conventions: [docs/agents/issue-tracker.md](../../agents/issue-tracker.md). If this file and the parent control-plane spec disagree on product intake, the parent wins.

## Intent

Run a reversible process trial: **GitHub Issues** are the development driver and agent pickup queue for work *on this factory repository* (`Prismcro/dark-code-factory`). **ShopUp** remains the product intake board and the historical/product-shaped backlog (board `dark-code-factory`, id 103). The two surfaces are mirrored with cross-links; Issues do not replace ShopUp for factory claim.

This trial does not change OpenTofu, Worker secrets, or the approved control-plane goals **G1** / **N2** / **N5**. The registry **`factory_repo` refusal stays**: the factory does not build the factory repository.

## Goals

- **G1.** Agents and humans pick DCF-repo work from GitHub Issues labeled `ready-for-agent` (or other triage labels), using `gh` and native labels.
- **G2.** Keep ShopUp board 103 as the product-shaped backlog and the surface the future claim loop will poll.
- **G3.** Mirror each live ShopUp parent/slice as a GitHub Issue with bidirectional links (`ShopUp: https://tasks.shopup.vip/boards/103?task=<id>` in the Issue body / Issue URL on the ShopUp comment).
- **G4.** Document the **critical path to an operational factory** without redesigning product intake or allowing the factory repo as a build target.

## Non-goals

- **N1.** Replacing ShopUp as product intake or changing **G1** / **N2** / **N5**.
- **N2.** Making the factory repository a registered build target (lifting `factory_repo`).
- **N3.** Continuous ShopUp↔Issues sync automation.
- **N4.** New infra, env vars, Actions workflows, or MCP servers for this trial.
- **N5.** Implementing F2 / F3 / F4 product code in this trial.

## Anti-goals

- **AG1.** Agents treating ShopUp board 103 and GitHub Issues as interchangeable for the same pickup without reading which surface owns agent work.
- **AG2.** Factory claim reading GitHub Issues instead of ShopUp Ready to Build.
- **AG3.** A silent second backlog with no cross-links (drift with no trail).

## Constraints

- Remote is `https://github.com/Prismcro/dark-code-factory.git`. `gh` applies to this-repo Issues and PRs.
- Triage role strings stay the five canonical names in [triage-labels.md](../../agents/triage-labels.md). On GitHub they are real labels; on ShopUp they remain a `Triage:` description line.
- Mirror is one-time for the trial kickoff; later drift is fixed by hand or by ending the trial.
- Product docs (`GLOSSARY.md`, control-plane spec, claim-loop design) keep ShopUp ticket language for the factory product.

## Approaches

Three ways to run the trial were considered:

1. **Docs + one-time `gh` mirror + label set** (chosen). Smallest, reversible, no sync daemon.
2. Docs + automated sync script. Deferred: drift cost without payoff for a trial.
3. Docs + GitHub Project as a second kanban. Deferred: repository Issues plus labels are enough for agent pickup.

**Decisions locked with the partner (2026-12-15):**

- **1.1 Process only** — Issues drive this-repo development; operational “self-building” means the factory builds *other* registered targets; `factory_repo` stays refused; no infra change for the trial.
- **2.2 Mirror** — Keep ShopUp slices; create matching Issues; Issues are the agent pickup surface.

## Split of surfaces

| Surface | Owns |
| --- | --- |
| **GitHub Issues** (this repo) | Agent/human development queue for the factory codebase; triage labels; PR linkage |
| **ShopUp board 103** | Product intake shape; historical/product backlog; future Worker claim list (Ready to Build) |
| **GitHub PRs / Actions** | Code review and (later) factory build execution — unchanged from parent |

### Mirror rules

- One GitHub Issue per live ShopUp parent and slice on board 103.
- Issue body includes a short plain-words block, `ShopUp: https://tasks.shopup.vip/boards/103?task=<id>`, and dependency notes (GitHub `--blocked-by` when available, else body `Blocked by:` lines using GitHub issue numbers after create).
- Each ShopUp task gets a comment with the GitHub Issue URL stating that agent pickup is on GitHub for this trial.
- Issues do **not** replace ShopUp for factory claim.

### Agent conventions

See [issue-tracker.md](../../agents/issue-tracker.md). Pickup: Issues with `ready-for-agent`. New *this-repo* development work is filed as a GitHub Issue first; if it must also appear on the product board, create or update the ShopUp mirror and cross-link.

## Critical path to operational factory (ASAP)

“This repo DCF self building” under **1.1** does **not** mean the Worker opens PRs into `dark-code-factory`. The registry refuses that target. Operational readiness means: the factory can claim a ShopUp ticket on a **non-factory** registered board and advance through claim (then intake, then build) on that target.

**Ordered critical path (do not reorder for speed theater):**

1. **F2 claim-loop remainder** — cron → queue → `decideClaim` → ShopUp move + dispatch stub ([2026-11-16-claim-loop-design.md](2026-11-16-claim-loop-design.md); ShopUp [#4503](https://tasks.shopup.vip/boards/103?task=4503)). This is the ASAP agent-pickup priority on the GitHub mirror (`ready-for-agent`).
2. **F1 registry sync** (or temporary seed already in F2) — registered non-factory projects in Supabase ([#4505](https://tasks.shopup.vip/boards/103?task=4505)).
3. **F3 ticket intake I/O** — attachments / escalate writes ([#4504](https://tasks.shopup.vip/boards/103?task=4504)).
4. **F4 build workflow** on a **non-factory** registered target ([#4500](https://tasks.shopup.vip/boards/103?task=4500)).
5. Then F5 / F6 as designed.

Anything that reopens `factory_repo` or replaces ShopUp intake is a **new** control-plane decision, not this trial.

## Success criteria (end of trial)

Choose one explicitly when ending the trial:

1. **Keep** — Issues remain this-repo agent queue; ShopUp stays product; mirrors maintained by convention.
2. **Revert** — Agent docs point only at ShopUp again; close or label Issues as historical.
3. **Reopen product dogfood** — Separate design to lift `factory_repo` and/or change intake (out of scope here).

## What this leaves to the builder

- Creating the five triage labels and the one-time Issue mirrors; commenting ShopUp with Issue URLs.
- Updating `AGENTS.md`, agent tracker docs, and README tracker line to match this split.
- Not changing `infra/`, `docs/environment-variables.md`, or approved product specs except optional one-line pointers to this trial.
