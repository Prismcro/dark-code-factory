locals {
  bucket_name            = "dcf-vertex-${var.environment}-state-${var.project_id}"
  deploy_workflow_prefix = "${var.factory_repository}/.github/workflows/vertex-deploy.yml@"
  invoke_workflow_prefixes = [
    "${var.factory_repository}/.github/workflows/vertex-smoke.yml@",
    "${var.factory_repository}/.github/workflows/demo-ready-for-agent.yml@",
    "${var.factory_repository}/.github/workflows/demo-ready-for-agent-prod.yml@",
  ]
  invoke_workflow_condition = join(
    " || ",
    [for p in local.invoke_workflow_prefixes : "attribute.workflow_ref.startsWith('${p}')"],
  )
  ref_condition      = "attribute.ref.startsWith('refs/heads/feature/') || attribute.ref == 'refs/heads/main'"
  repo_env_condition = "attribute.repository == \"${var.factory_repository}\" && attribute.environment == \"${var.environment}\""
}

resource "google_storage_bucket" "state" {
  name                        = local.bucket_name
  location                    = var.region
  uniform_bucket_level_access = true
  versioning {
    enabled = true
  }
  public_access_prevention = "enforced"
}

resource "google_service_account" "deploy" {
  account_id   = "dcf-vertex-deploy"
  display_name = "DCF Vertex deploy (${var.environment})"
}

resource "google_service_account" "invoke" {
  account_id   = "dcf-vertex-invoke"
  display_name = "DCF Vertex invoke (${var.environment})"
}

resource "google_iam_workload_identity_pool" "github" {
  workload_identity_pool_id = "dcf-github-${var.environment}"
  display_name              = "DCF GitHub ${var.environment}"
}

resource "google_iam_workload_identity_pool_provider" "github_deploy" {
  workload_identity_pool_id          = google_iam_workload_identity_pool.github.workload_identity_pool_id
  workload_identity_pool_provider_id = "github-deploy"
  display_name                       = "GitHub Actions (deploy)"
  attribute_mapping = {
    "google.subject"         = "assertion.sub"
    "attribute.repository"   = "assertion.repository"
    "attribute.ref"          = "assertion.ref"
    "attribute.environment"  = "assertion.environment"
    "attribute.workflow_ref" = "assertion.job_workflow_ref"
    "attribute.actor"        = "'deploy'"
  }
  attribute_condition = "${local.repo_env_condition} && (${local.ref_condition}) && attribute.workflow_ref.startsWith('${local.deploy_workflow_prefix}')"
  oidc {
    issuer_uri = "https://token.actions.githubusercontent.com"
  }
}

resource "google_iam_workload_identity_pool_provider" "github_invoke" {
  workload_identity_pool_id          = google_iam_workload_identity_pool.github.workload_identity_pool_id
  workload_identity_pool_provider_id = "github-invoke"
  display_name                       = "GitHub Actions (invoke)"
  attribute_mapping = {
    "google.subject"         = "assertion.sub"
    "attribute.repository"   = "assertion.repository"
    "attribute.ref"          = "assertion.ref"
    "attribute.environment"  = "assertion.environment"
    "attribute.workflow_ref" = "assertion.job_workflow_ref"
    "attribute.actor"        = "'invoke'"
  }
  attribute_condition = "${local.repo_env_condition} && (${local.ref_condition}) && (${local.invoke_workflow_condition})"
  oidc {
    issuer_uri = "https://token.actions.githubusercontent.com"
  }
}

resource "google_service_account_iam_member" "deploy_wif" {
  service_account_id = "projects/${var.project_id}/serviceAccounts/${google_service_account.deploy.email}"
  role               = "roles/iam.workloadIdentityUser"
  member             = "principalSet://iam.googleapis.com/${google_iam_workload_identity_pool.github.name}/attribute.actor/deploy"
}

resource "google_service_account_iam_member" "invoke_wif" {
  service_account_id = "projects/${var.project_id}/serviceAccounts/${google_service_account.invoke.email}"
  role               = "roles/iam.workloadIdentityUser"
  member             = "principalSet://iam.googleapis.com/${google_iam_workload_identity_pool.github.name}/attribute.actor/invoke"
}

resource "google_storage_bucket_iam_member" "deploy_state" {
  bucket = google_storage_bucket.state.name
  role   = "roles/storage.objectAdmin"
  member = "serviceAccount:${google_service_account.deploy.email}"
}

resource "google_project_iam_member" "deploy_aiplatform" {
  project = var.project_id
  role    = "roles/aiplatform.admin"
  member  = "serviceAccount:${google_service_account.deploy.email}"
}

resource "google_project_iam_member" "deploy_service_usage" {
  project = var.project_id
  role    = "roles/serviceusage.serviceUsageAdmin"
  member  = "serviceAccount:${google_service_account.deploy.email}"
}

resource "google_project_iam_member" "deploy_orgpolicy" {
  project = var.project_id
  role    = "roles/orgpolicy.policyAdmin"
  member  = "serviceAccount:${google_service_account.deploy.email}"
}

resource "google_project_iam_member" "invoke_aiplatform" {
  project = var.project_id
  role    = "roles/aiplatform.user"
  member  = "serviceAccount:${google_service_account.invoke.email}"
}