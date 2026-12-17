locals {
  models_raw      = jsondecode(file(var.models_config_path))
  env_raw         = jsondecode(file(var.environments_config_path))
  env_rec         = local.env_raw.environments[var.environment]
  vertex_location = local.env_rec.vertex_location
  policy_values   = [for m in local.models_raw.models : m.policy_predict]
  openai_base     = "https://aiplatform.googleapis.com/v1/projects/${var.project_id}/locations/${local.vertex_location}/publishers/openai/v1"
}