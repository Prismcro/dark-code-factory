mock_provider "google" {}

run "deploy_policy_from_models_file" {
  command = plan

  variables {
    project_id                     = "proj-dev"
    environment                    = "dev"
    invoke_service_account_email   = "invoke@proj-dev.iam.gserviceaccount.com"
    state_bucket                   = "dcf-vertex-dev-state-proj-dev"
    enable_vertex_model_org_policy = false
  }

  assert {
    condition     = length(output.policy_predict_values) == 2
    error_message = "policy must include both allowlisted models"
  }

  assert {
    condition = contains(
      output.policy_predict_values,
      "publishers/meta/models/muse-ember-1.1:predict",
    )
    error_message = "meta muse policy entry missing"
  }

  assert {
    condition = contains(
      output.policy_predict_values,
      "publishers/google/models/gemini-3.7-flash:predict",
    )
    error_message = "openai sol policy entry missing"
  }

  assert {
    condition     = output.github_environment_variables["DCF_DEMO_WRITER_MODEL"] == "muse-ember-1.1"
    error_message = "writer model from environment config"
  }

  assert {
    condition = !contains(
      keys(output.github_environment_variables),
      "DCF_DEMO_PROVIDER",
    )
    error_message = "deploy must not publish provider activation variable"
  }
}