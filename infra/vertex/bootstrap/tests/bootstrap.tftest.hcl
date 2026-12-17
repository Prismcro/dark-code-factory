mock_provider "google" {}

override_resource {
  target = google_service_account.deploy
  values = {
    email = "dcf-vertex-deploy@proj-dev.iam.gserviceaccount.com"
    id    = "projects/proj-dev/serviceAccounts/dcf-vertex-deploy@proj-dev.iam.gserviceaccount.com"
  }
}

override_resource {
  target = google_service_account.invoke
  values = {
    email = "dcf-vertex-invoke@proj-dev.iam.gserviceaccount.com"
    id    = "projects/proj-dev/serviceAccounts/dcf-vertex-invoke@proj-dev.iam.gserviceaccount.com"
  }
}

run "bootstrap_outputs_four_github_keys" {
  command = plan

  variables {
    project_id         = "proj-dev"
    environment        = "dev"
    factory_repository = "Prismcro/dark-code-factory"
    region             = "us-central1"
  }

  assert {
    condition = contains(
      keys(output.github_environment_variables),
      "VERTEX_PROJECT_ID",
    )
    error_message = "bootstrap must output VERTEX_PROJECT_ID"
  }

  assert {
    condition = contains(
      keys(output.github_environment_variables),
      "VERTEX_WIF_PROVIDER",
    )
    error_message = "bootstrap must output VERTEX_WIF_PROVIDER"
  }

  assert {
    condition = contains(
      keys(output.github_environment_variables),
      "VERTEX_INVOKE_WIF_PROVIDER",
    )
    error_message = "bootstrap must output VERTEX_INVOKE_WIF_PROVIDER"
  }

  assert {
    condition = contains(
      keys(output.github_environment_variables),
      "VERTEX_INVOKE_SERVICE_ACCOUNT",
    )
    error_message = "bootstrap must output invoke service account"
  }

  assert {
    condition = contains(
      keys(output.github_environment_variables),
      "VERTEX_DEPLOY_SERVICE_ACCOUNT",
    )
    error_message = "bootstrap must output deploy service account"
  }

  assert {
    condition = contains(
      keys(output.github_environment_variables),
      "VERTEX_STATE_BUCKET",
    )
    error_message = "bootstrap must output state bucket"
  }

  assert {
    condition     = output.github_environment_variables["VERTEX_PROJECT_ID"] == "proj-dev"
    error_message = "project id must match variable"
  }
}