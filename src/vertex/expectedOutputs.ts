import { loadVertexEnvironments } from "./inventory.ts"

export function validateOutputsForEnvironment(
  environment: string,
  map: Record<string, string>,
): string[] {
  const file = loadVertexEnvironments()
  const rec = file.environments[environment]
  if (!rec) return [`unknown vertex environment ${environment}`]
  if (rec.github_environment !== environment) {
    return [`config github_environment mismatch for ${environment}`]
  }
  const errs: string[] = []
  if (map.DCF_DEMO_WRITER_MODEL !== rec.writer_model) {
    errs.push("DCF_DEMO_WRITER_MODEL")
  }
  if (map.DCF_DEMO_REVIEWER_MODEL !== rec.reviewer_model) {
    errs.push("DCF_DEMO_REVIEWER_MODEL")
  }
  if (map.VERTEX_LOCATION !== rec.vertex_location) {
    errs.push("VERTEX_LOCATION")
  }
  return errs
}