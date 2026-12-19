# Vertex AI bootstrap (factory)

Operator runbook for per-environment managed Vertex inference (`dev`, `prod`).

## Personal / solo GCP (no organization)

Project-scoped `vertexai.allowedModels` org policy often **cannot** be created on personal accounts (`orgpolicy.policies.create` denied even as Owner). The deploy root defaults `enable_vertex_model_org_policy = false` so OpenTofu only enables the Vertex API and syncs GitHub vars. Allowlisting is enforced in-app (`config/vertex-models.json`) plus Marketplace entitlements. Smoke skips the disallowed-model org-policy probe unless you set GitHub variable `VERTEX_ENABLE_MODEL_ORG_POLICY=true` after enabling policy on a capable project.

To turn cloud policy on later (Workspace / org-backed project): `TF_VAR_enable_vertex_model_org_policy=true` on **vertex-deploy**.

## Prerequisites (outside OpenTofu)

- Google Cloud billing and enabled APIs: partner writer `muse-ember-1.1` (Marketplace); reviewer `gemini-3.7-flash` (Google model on Vertex, `generateContent`)
- Publisher consent and any inherited org policy allowances (org-backed projects only)
- `gh` authenticated to the factory repo with permission to manage **environment** variables
- `gcloud` and `tofu` on the operator machine for bootstrap

## Order

1. Create GitHub environments `dev` and `prod` on the factory repo.
2. Seed placeholders: `node --experimental-strip-types scripts/vertex-sync.ts seed dev` (repeat for `prod`).
3. Bootstrap trust and state (operator credentials): `tofu -chdir=infra/vertex/bootstrap apply` with `TF_VAR_project_id`, `TF_VAR_environment`, `TF_VAR_factory_repository`.
4. Sync bootstrap outputs: `node --experimental-strip-types scripts/vertex-sync.ts bootstrap <env> <bootstrap-output.json>`.
5. Run **vertex-deploy** workflow (dispatch) for the environment; download artifact; `vertex-sync.ts runtime <env> <deploy-output.json>`.
6. Run **vertex-smoke** workflow to validate invoke WIF + writer smoke on the synthetic target.

There is **no** `activate` phase or `DCF_DEMO_PROVIDER` GitHub variable after the 2026-12-19 ShopUp-only rollback. Invoke trust admits only `vertex-smoke.yml` (deploy admits `vertex-deploy.yml`).

## Live verification gates

| Environment | Bootstrap apply | Deploy apply | Smoke run |
| --- | --- | --- | --- |
| dev | pending operator | pending | pending |
| prod | pending | pending | pending |

Record Actions URLs when complete.

## Recovery

- Bootstrap and deploy use separate state buckets (from bootstrap output `VERTEX_STATE_BUCKET`).
- Re-run `bootstrap` / `runtime` sync phases after output changes; `seed` preserves existing non-placeholder values.