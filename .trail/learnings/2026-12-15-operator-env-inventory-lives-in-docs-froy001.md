---
title: Operator env inventory lives in docs/environment-variables.md
author: Froy001
date: 2026-12-15
branch: feature/dcf-control-plane
id: l-8b89dfb6
scope: repo
status: active
src: agent
touches:
  - AGENTS.md
  - README.md
  - infra/variables.tf
  - infra/secrets.tf
  - infra/worker.tf
---

## Decided
Keep a living inventory of every operator `.env` / `TF_VAR_*` / Cloudflare Worker binding in `docs/environment-variables.md`, with an origin (vendor or generator) per variable. Update that file whenever a seam adds, renames, or retires a var. README Setup and AGENTS.md point at it.

## Tried and ruled out
Relying on Trail ask alone for this repo's env surface: the current graph answers with unrelated `packages/*` monorepo hits, so inventory was taken from `.env` comments, `infra/variables.tf`, `infra/secrets.tf`, `infra/worker.tf`, and bootstrap design instead.

## Watch out
Empty `TF_VAR_claude_api_key` / `shopup_token` / `github_app_private_key` must leave live Worker secrets (checksum memory under `infra/.memory/`). `CLOUDFLARE_API_TOKEN` and `SUPABASE_ACCESS_TOKEN` are apply auth only — not Worker secrets.

In the code:
- docs/environment-variables.md
- .envrc (direnv dotenv)
- infra/secrets.tf, infra/variables.tf, infra/worker.tf
