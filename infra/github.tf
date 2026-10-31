# The App id may be stored. The private key is not a resource attribute.
resource "terraform_data" "github_app" {
  depends_on = [data.external.operator_tokens]

  triggers_replace = fileexists("${path.module}/.memory/github_app_id") ? file("${path.module}/.memory/github_app_id") : ""

  provisioner "local-exec" {
    command     = "node --experimental-strip-types infra/scripts/github-app.ts"
    working_dir = abspath("${path.module}/..")
    environment = {
      TF_VAR_github_owner       = var.github_owner
      TF_VAR_factory_repository = var.factory_repository
    }
  }
}
