import type { VertexModelRecord } from "./inventory.ts"

/** Authoritative catalog fields (publisher docs); keep in sync with config/vertex-models.json. */
export const AUTHORITATIVE_MODELS: Record<string, VertexModelRecord> = {
  "muse-ember-1.1": {
    name: "muse-ember-1.1",
    publisher: "meta",
    canonical_id: "meta/muse-ember-1.1",
    location: "global",
    responses_host: "aiplatform.googleapis.com",
    responses_path: "/v1/projects/{project_id}/locations/global/publishers/meta/v1/responses",
    policy_predict: "publishers/meta/models/muse-ember-1.1:predict",
  },
  "gemini-3.7-flash": {
    name: "gemini-3.7-flash",
    publisher: "google",
    canonical_id: "google/gemini-3.7-flash",
    location: "global",
    inference_api: "generateContent",
    responses_host: "aiplatform.googleapis.com",
    responses_path:
      "/v1/projects/{project_id}/locations/global/publishers/google/models/gemini-3.7-flash:generateContent",
    policy_predict: "publishers/google/models/gemini-3.7-flash:predict",
  },
}

export function catalogMismatch(model: VertexModelRecord): string | null {
  const auth = AUTHORITATIVE_MODELS[model.name]
  if (!auth) return `unknown model name ${model.name}`
  for (const key of Object.keys(auth) as (keyof VertexModelRecord)[]) {
    if (model[key] !== auth[key]) {
      return `${model.name}: field ${key} does not match authoritative catalog`
    }
  }
  return null
}