# Factory Vertex AI inference

Status: proposed, pending design approval.

## Outcome

The factory uses Google-managed inference for writer, reviewer, and rework in each configured environment. It starts with exactly `muse-ember-1.1` and `gpt-6.2-sol`. The factory owns the endpoint configuration and identities; a target repository needs only the factory's normal registration and repository access. This does not install an inference workflow, key, or configuration in a target repo or give generated apps inference access.

This cutover covers the runnable issue-driven harness in this branch, using the existing provider seam for future factory callers. It does not implement a separate registered-target build driver. Preserve legacy stub and direct-provider modes for existing callers outside the Vertex-managed path; neither `dev` nor `prod` Vertex runs may select those direct providers.

## Approaches

1. **Chosen: Vertex AI only.** Use project-scoped Model Garden inference on the two managed publisher routes. One factory provider handles routing. There is no model server, proxy service, or dedicated Vertex endpoint resource to deploy.
2. **Vertex AI plus Bedrock.** That adds AWS identity, billing, and routing for a fallback. It was declined; it also would not establish availability of Muse Ember on Bedrock.

## Environment and infrastructure

- Define environments in a reviewed inventory. Start with `dev` and `prod` (proposed defaults; the factory repo had no GitHub environments when checked). Map each to a distinct Google Cloud project, distinct deployment and inference identities, a protected GitHub environment, and separate OpenTofu state. Missing mappings fail closed; no implicit project or environment fallback.
- Use a separate Vertex OpenTofu root from the existing Cloudflare/Supabase/GitHub App bootstrap. An authorized operator runs an idempotent local bootstrap with Google user credentials to establish the state backend and GitHub OIDC trust. CI then handles regular Vertex plans/applies without re-running the existing interactive GitHub App bootstrap. Scope IAM and state access to the environment, keep the state private and versioned, and serialize applies per environment. Protect production applies and admit only the intended factory repository, workflow/ref, and environment to the relevant identities.
- The runtime root manages API/model enablement and the project-scoped Model Garden allow policy. The operator owns prerequisites requiring authority outside that root: billing, Marketplace procurement, publisher terms or consent, and any inherited policy changes. Do not ignore a parent policy, silently remove another project's permissions, or grant inference identities ability to deploy, enable models, or change policy.
- Both models use the Responses API and share the `global` location, but use different publisher URLs. Muse Ember is Preview and global-only. Start the `dev` smoke with a synthetic target. Before sending private source, diffs, or test output, use only targets whose data owners authorize that disclosure; registration alone is not consent. Use stateless requests where supported and do not assume statelessness grants zero data retention. Missing access stops that environment's rollout without substitution.
- Production rollout requires explicit acceptance of Preview and global processing for authorized target data. If a target requires a geographic processing boundary, do not onboard it to these routes.

## Model selection and enforcement

- One version-controlled allowlist maps each factory-visible name to a publisher, canonical Model Garden ID, and supported Responses route/location. Adding a supported model is one reviewed entry. A new protocol is a provider change, not a way to bypass validation.
- Derive the application lookup and [Model Garden `:predict` policy](https://docs.cloud.google.com/gemini-enterprise-agent-platform/models/control-model-access) from that same list. Reject unknown names before dispatch. CI validates changed entries against authoritative publisher metadata and checks the requested route; report the offending name and distinguish unknown model, unsupported route, access/entitlement, and transient checks. Test the effective policy using a direct call under the runtime identity to a real disallowed model, so the app's input check cannot mask a cloud-policy gap.
- Keep independent writer/reviewer model selection with rework following the writer; propose Ember for writer/rework and Sol for reviewer initially. Keep stub mode available for offline tests. When Vertex mode is selected, missing configuration or a failed inference call does not fall back to another provider.

## GitHub and trust boundaries

- Use GitHub OIDC and Google Workload Identity Federation for short-lived credentials. The factory workflow's trusted inference component gets invocation access only. Target code and generated test commands run in an isolated execution boundary with no Google token, metadata access, OIDC request variables, credential file, or host mount that exposes credentials. Merely unsetting a key in the existing harness process is insufficient.
- Proposed dispatch default: existing issue-label runs may use `dev` after it is configured. Start `prod` runs only via an operator dispatch selecting `prod` from a trusted ref, subject to the production environment protection. Never choose an environment from issue text, model output, or target configuration.
- Bootstrap a complete, documented set of environment-scoped GitHub variables: `VERTEX_PROJECT_ID`, `VERTEX_LOCATION`, `VERTEX_RESPONSES_BASE_URL`, `VERTEX_WIF_PROVIDER`, `VERTEX_DEPLOY_SERVICE_ACCOUNT`, `VERTEX_INVOKE_SERVICE_ACCOUNT`, `VERTEX_STATE_BUCKET`, `DCF_DEMO_PROVIDER`, `DCF_DEMO_WRITER_MODEL`, and `DCF_DEMO_REVIEWER_MODEL`. Use an explicit `UNSET` placeholder for values that are not known yet; cloud jobs fail early on any placeholder they require. Turn off live Vertex selection until publishing succeeds. Model publisher paths are derived from the allowlist, not separately editable GitHub variables.
- OpenTofu outputs project, location, base URL, publisher routes, and non-secret identity/backend identifiers. A documented, rerunnable operator sync seeds missing placeholders, promotes validated outputs into the matching GitHub environment, and verifies the effective values. It only owns this feature's named variables and leaves unrelated configuration alone. Check the environment/project pairing before any write. Do not give the cloud deploy job blanket GitHub administration to perform the sync.
- No service-account key, bearer token, or API key belongs in outputs, GitHub settings, OpenTofu state, or logs. There are no new GitHub secrets to seed for Vertex. Update `docs/environment-variables.md` and the local bootstrap instructions with the owner, origin, and consumer of each value.

## Acceptance and rollout

1. **First kept slice:** locally bootstrap `dev`, use factory CI to deploy it, publish its environment variables, and run a real factory writer call to Muse against a non-factory target without changing that repo's inference configuration. Keep the stub path and add a failing check before implementing each seam. Test that generated commands cannot see or mint Google credentials.
2. Check both models with real inference in every configured environment, then smoke the live writer/reviewer/rework path. Exercise a second registered target against the same factory configuration to check portability. The factory must still refuse itself as a target.
3. An allowlist typo fails validation with the supplied name; an authorized runtime identity gets a policy denial on a direct request to a disallowed model; and the wrong environment or an untrusted workflow cannot obtain invocation credentials. Validate policy enforcement on both publisher routes in `dev` before widening. Use a known-callable control or provider evidence that identifies the model-access policy as the cause; an entitlement error or generic `403` does not count. If either route bypasses the policy, stop the rollout: in-app validation alone is insufficient.
4. Prove a second bootstrap/apply is idempotent, a missing placeholder stops the affected cloud job, and an interrupted configuration publish can be rerun before enabling live inference. Record completed live verification per environment; a stub result is not proof of cloud access.

References: [Muse Ember model card](https://docs.cloud.google.com/gemini/platform/models/partner-models/meta/muse-ember-1-1), [GPT‑6.2 Sol model card](https://docs.cloud.google.com/gemini/platform/models/partner-models/openai/gpt-6-2-sol), [partner model enablement](https://docs.cloud.google.com/gemini/platform/models/partner-models/enable-partner-models), and [GitHub federation](https://docs.cloud.google.com/iam/docs/workload-identity-federation-with-deployment-pipelines).
