output "environment" {
  value = var.environment
}

output "project_id" {
  value = var.project_id
}

output "github_environment_variables" {
  value = {
    VERTEX_PROJECT_ID             = var.project_id
    VERTEX_WIF_PROVIDER           = google_iam_workload_identity_pool_provider.github_deploy.name
    VERTEX_INVOKE_WIF_PROVIDER    = google_iam_workload_identity_pool_provider.github_invoke.name
    VERTEX_DEPLOY_SERVICE_ACCOUNT = google_service_account.deploy.email
    VERTEX_INVOKE_SERVICE_ACCOUNT = google_service_account.invoke.email
    VERTEX_STATE_BUCKET           = google_storage_bucket.state.name
  }
}