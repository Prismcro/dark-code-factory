# A missing operator token fails the plan before this password is stored.
resource "random_password" "database" {
  length = 32

  depends_on = [data.external.operator_tokens]
}

resource "supabase_project" "factory" {
  organization_id   = var.supabase_organization_id
  name              = "dark-code-factory"
  region            = var.region
  instance_size     = "micro"
  database_password = random_password.database.result

  # service_role_key is empty unless the legacy JWT keys are enabled.
  legacy_api_keys_enabled = true
}

data "supabase_apikeys" "factory" {
  project_ref = supabase_project.factory.id
}

# ponytail: runs once on create. A replaced project does not reapply the
# extension until this resource is tainted. Upgrade: triggers_replace on the project id.
resource "terraform_data" "vector" {
  depends_on = [supabase_project.factory]

  provisioner "local-exec" {
    command     = "psql -h db.${supabase_project.factory.id}.supabase.co -p 5432 -U postgres -d postgres -v ON_ERROR_STOP=1 -f infra/vector.sql"
    working_dir = abspath("${path.module}/..")
    environment = {
      PGPASSWORD = random_password.database.result
      PGSSLMODE  = "require"
    }
  }
}
