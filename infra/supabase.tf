# A missing operator token fails the plan before this password is stored.
resource "random_password" "database" {
  length = 32

  depends_on = [data.external.operator_tokens]
}

resource "supabase_project" "factory" {
  organization_id   = var.supabase_organization_id
  name              = "dark-code-factory"
  region            = var.region
  # Free plan rejects desired_instance_size; omit and take the org default.
  database_password = random_password.database.result

  # service_role_key is empty unless the legacy JWT keys are enabled.
  legacy_api_keys_enabled = true
}

data "supabase_apikeys" "factory" {
  project_ref = supabase_project.factory.id
}

# url is pool mode to connection string. Session mode is the IPv4 path.
# The direct host db.<ref>.supabase.co is IPv6-only.
data "supabase_pooler" "factory" {
  project_ref = supabase_project.factory.id
}

locals {
  # API often returns only transaction (:6543). Session mode is the same host on :5432.
  pooler_session_url = coalesce(
    try(data.supabase_pooler.factory.url["session"], ""),
    replace(try(data.supabase_pooler.factory.url["transaction"], ""), ":6543/", ":5432/"),
  )
}

resource "terraform_data" "vector" {
  depends_on = [supabase_project.factory]

  triggers_replace = {
    project_id = supabase_project.factory.id
  }

  provisioner "local-exec" {
    command     = <<-EOT
      set -eu
      if [ -z "$SUPABASE_SESSION_POOLER_URL" ]; then
        echo "the direct database host is IPv6-only and the IPv4 add-on or the session pooler is required" >&2
        exit 1
      fi
      after_at="$${SUPABASE_SESSION_POOLER_URL##*@}"
      host="$${after_at%%:*}"
      port="$${after_at#*:}"
      port="$${port%%/*}"
      case "$port" in
        ''|*[!0-9]*)
          echo "supabase session pooler connection string has no port" >&2
          exit 1
          ;;
      esac
      if [ -z "$host" ]; then
        echo "supabase session pooler connection string has no host" >&2
        exit 1
      fi
      psql -h "$host" -p "$port" -U "postgres.${supabase_project.factory.id}" -d postgres -v ON_ERROR_STOP=1 -f infra/vector.sql
    EOT
    working_dir = abspath("${path.module}/..")
    environment = {
      PGPASSWORD                  = random_password.database.result
      PGSSLMODE                   = "require"
      SUPABASE_SESSION_POOLER_URL = local.pooler_session_url
    }
  }
}
