import fs from "node:fs"
import path from "node:path"

export type VertexInferenceApi = "responses" | "generateContent"

export type VertexModelRecord = {
  name: string
  publisher: string
  canonical_id: string
  location: string
  responses_host: string
  responses_path: string
  policy_predict: string
  /** Partner models use OpenAI-shaped Responses API; Google Gemini uses generateContent. */
  inference_api?: VertexInferenceApi
}

export type VertexEnvironmentRecord = {
  github_environment: string
  vertex_location: string
  writer_model: string
  reviewer_model: string
}

export type VertexEnvironmentsFile = {
  factory_repository: string
  trusted_ref_prefixes: string[]
  environments: Record<string, VertexEnvironmentRecord>
}

export type VertexModelsFile = {
  models: VertexModelRecord[]
}

const REPO_ROOT = path.resolve(import.meta.dirname, "../..")

export function repoPath(...parts: string[]): string {
  return path.join(REPO_ROOT, ...parts)
}

export function loadVertexEnvironments(
  filePath = repoPath("config", "vertex-environments.json"),
): VertexEnvironmentsFile {
  return JSON.parse(fs.readFileSync(filePath, "utf8")) as VertexEnvironmentsFile
}

export function loadVertexModels(
  filePath = repoPath("config", "vertex-models.json"),
): VertexModelsFile {
  return JSON.parse(fs.readFileSync(filePath, "utf8")) as VertexModelsFile
}

export function modelByName(models: VertexModelRecord[], name: string): VertexModelRecord | undefined {
  return models.find((m) => m.name === name)
}

export function responsesUrl(model: VertexModelRecord, projectId: string): string {
  const pathPart = model.responses_path.replace("{project_id}", projectId)
  return `https://${model.responses_host}${pathPart}`
}

export function assertInventorySane(
  envFile: VertexEnvironmentsFile,
  modelsFile: VertexModelsFile,
): string[] {
  const errors: string[] = []
  const names = new Set<string>()
  for (const m of modelsFile.models) {
    if (names.has(m.name)) errors.push(`duplicate model name: ${m.name}`)
    names.add(m.name)
  }
  const projects = new Set<string>()
  const buckets = new Set<string>()
  for (const [key, rec] of Object.entries(envFile.environments)) {
    if (rec.github_environment !== key) {
      errors.push(`environment ${key}: github_environment mismatch`)
    }
    for (const modelName of [rec.writer_model, rec.reviewer_model]) {
      if (!modelByName(modelsFile.models, modelName)) {
        errors.push(`environment ${key}: unknown model ${modelName}`)
      }
    }
  }
  void projects
  void buckets
  return errors
}