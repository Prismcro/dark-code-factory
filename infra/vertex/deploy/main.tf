resource "google_project_service" "aiplatform" {
  project            = var.project_id
  service            = "aiplatform.googleapis.com"
  disable_on_destroy = false
}

resource "google_org_policy_policy" "allowed_models" {
  count = var.enable_vertex_model_org_policy ? 1 : 0

  name   = "projects/${var.project_id}/policies/vertexai.allowedModels"
  parent = "projects/${var.project_id}"

  spec {
    rules {
      values {
        allowed_values = local.policy_values
      }
    }
  }

  depends_on = [google_project_service.aiplatform]
}