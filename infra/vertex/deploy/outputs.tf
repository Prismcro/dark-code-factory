output "environment" {
  value = var.environment
}

output "project_id" {
  value = var.project_id
}

output "publisher_responses_urls" {
  value = {
    for m in local.models_raw.models : m.name => replace(
      "https://${m.responses_host}${m.responses_path}",
      "{project_id}",
      var.project_id,
    )
  }
}

output "policy_predict_values" {
  value = local.policy_values
}

output "vertex_model_org_policy_enabled" {
  value = var.enable_vertex_model_org_policy
}

output "github_environment_variables" {
  value = {
    VERTEX_PROJECT_ID             = var.project_id
    VERTEX_LOCATION               = local.vertex_location
    VERTEX_RESPONSES_BASE_URL     = local.openai_base
    VERTEX_INVOKE_SERVICE_ACCOUNT = var.invoke_service_account_email
    DCF_DEMO_WRITER_MODEL         = local.env_rec.writer_model
    DCF_DEMO_REVIEWER_MODEL       = local.env_rec.reviewer_model
    DCF_DEMO_PROVIDER             = "UNSET"
  }
}