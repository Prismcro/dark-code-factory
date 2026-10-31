# The App id may be stored by the script. The private key is not a resource attribute.
# The id file appears during this provisioner. Triggering on it replaces the resource once.
resource "terraform_data" "github_app" {
  depends_on = [data.external.operator_tokens, cloudflare_workers_script.factory]

  provisioner "local-exec" {
    command     = "node --experimental-strip-types infra/scripts/github-app.ts"
    working_dir = abspath("${path.module}/..")
    environment = {
      TF_VAR_github_owner       = var.github_owner
      TF_VAR_factory_repository = var.factory_repository
    }
  }
}
