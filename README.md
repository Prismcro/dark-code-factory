# Dark Code Factory

One control plane that turns a planned ShopUp ticket into a reviewed pull request. A Cloudflare Worker orchestrates the run; the build executes on GitHub Actions.

Parent design: [docs/superpowers/specs/2026-10-25-dcf-control-plane-design.md](docs/superpowers/specs/2026-10-25-dcf-control-plane-design.md)  
Drawings: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) (Sheet 17 = build order)

## Status (2026-11-15)

Branch `feature/dcf-control-plane`. Tests: **55 pass**.

| Seam (Sheet 17) | Spec / plan | Code | Live |
| --- | --- | --- | --- |
| **F0 Bootstrap** | approved | done (`infra/`) | applied (Worker, Supabase+vector, App on factory repo, secrets) |
| **F1 Registry + plan contract** | approved | done (`src/registry/` pure accept / pin / file match) | no sync job yet |
| **F2 State machine + claim** | claim-decision approved | pure `decideClaim` done | no Worker cron, schema, or ShopUp/GitHub I/O |
| **F3 Ticket intake** | covered by F1 file match + parent | name match only | no attachment fetch / store / escalate writes |
| **F4 Build workflow** | not designed | — | — |
| **F5 Merge switch + PR sync** | not designed | — | — |
| **F6 Lessons** | not designed | — | — |

Tracker: ShopUp board [dark-code-factory](https://tasks.shopup.vip/boards/103) — parent [#4129](https://tasks.shopup.vip/boards/103?task=4129) (in progress). Slices: [#4503](https://tasks.shopup.vip/boards/103?task=4503) F2 claim loop → [#4505](https://tasks.shopup.vip/boards/103?task=4505) registry sync / [#4504](https://tasks.shopup.vip/boards/103?task=4504) F3 intake → [#4500](https://tasks.shopup.vip/boards/103?task=4500) F4 → [#4501](https://tasks.shopup.vip/boards/103?task=4501) F5 / [#4502](https://tasks.shopup.vip/boards/103?task=4502) F6.

## Setup

Operator env (via direnv / `.env`, not committed): Cloudflare + Supabase tokens, `TF_VAR_*` for region, account, org, owner, factory repo, and optional secret rotations.

**Living inventory (origins + Worker bindings):** [docs/environment-variables.md](docs/environment-variables.md) — update that file when seams add or rename vars.

```bash
cp .env.example .env   # placeholders + defaults; fill real tokens
direnv allow
cd infra
tofu apply             # idempotent; empty secret TF_VARs leave live secrets alone
```

App create/install needs one browser confirmation when memory has no App id / install yet.

## Usage

```bash
npm test     # node --experimental-strip-types --test
```

Worker today is an empty 404 shell so secrets have a script to bind to. Claim polling, credentials, and the Actions workflow arrive with later seams.

## What's next

1. **Brainstorm + plan F2 remainder** — Supabase tables, unique-constraint claim lock, Worker cron that lists Ready to Build, calls `decideClaim`, and performs the move (ShopUp + dispatch stubs). Thin vertical before F4.
2. **Registry sync job** — rest of F1: `projects/*.yaml` → Supabase validation (board/repo/App evidence).
3. **F3 I/O** — fetch matched attachments, store, escalate on unavailable; gzip optional.
4. Then **F4 → F5 → F6** per Sheet 17 (each needs its own design).
