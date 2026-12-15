# Read during plan. A missing token fails before checksum files or terraform_data change.
# The program reads the process environment and returns only "ok", never the token values.
data "external" "operator_tokens" {
  program = ["sh", "-c", <<EOT
if [ -z "$CLOUDFLARE_API_TOKEN" ] || [ -z "$SUPABASE_ACCESS_TOKEN" ]; then
  echo "CLOUDFLARE_API_TOKEN and SUPABASE_ACCESS_TOKEN are required" >&2
  exit 1
fi
echo '{"ok":"true"}'
EOT
  ]
}

module "claude_api_key" {
  source = "./modules/checksum"

  value    = var.claude_api_key
  previous = fileexists("${path.module}/.memory/claude_api_key.sha") ? file("${path.module}/.memory/claude_api_key.sha") : ""
}

resource "local_file" "claude_api_key" {
  filename        = "${path.module}/.memory/claude_api_key.sha"
  content         = module.claude_api_key.checksum
  file_permission = "0600"
  depends_on      = [terraform_data.claude_api_key]
}

resource "terraform_data" "claude_api_key" {
  depends_on = [data.external.operator_tokens, cloudflare_workers_script.factory]

  triggers_replace = {
    checksum = module.claude_api_key.checksum
  }

  provisioner "local-exec" {
    command     = "node --experimental-strip-types infra/scripts/put-worker-secret.ts CLAUDE_API_KEY claude_api_key"
    working_dir = abspath("${path.module}/..")
    environment = {
      TF_VAR_claude_api_key = var.claude_api_key
    }
  }
}

module "shopup_token" {
  source = "./modules/checksum"

  value    = var.shopup_token
  previous = fileexists("${path.module}/.memory/shopup_token.sha") ? file("${path.module}/.memory/shopup_token.sha") : ""
}

resource "local_file" "shopup_token" {
  filename        = "${path.module}/.memory/shopup_token.sha"
  content         = module.shopup_token.checksum
  file_permission = "0600"
  depends_on      = [terraform_data.shopup_token]
}

resource "terraform_data" "shopup_token" {
  # Serialize Worker secret PUTs — parallel applies hit Cloudflare 409/11024.
  depends_on = [data.external.operator_tokens, cloudflare_workers_script.factory, terraform_data.claude_api_key]

  triggers_replace = {
    checksum = module.shopup_token.checksum
  }

  provisioner "local-exec" {
    command     = "node --experimental-strip-types infra/scripts/put-worker-secret.ts SHOPUP_TOKEN shopup_token"
    working_dir = abspath("${path.module}/..")
    environment = {
      TF_VAR_shopup_token = var.shopup_token
    }
  }
}

module "github_app_private_key" {
  source = "./modules/checksum"

  value    = var.github_app_private_key
  previous = fileexists("${path.module}/.memory/github_app_private_key.sha") ? file("${path.module}/.memory/github_app_private_key.sha") : ""
}

resource "local_file" "github_app_private_key" {
  filename        = "${path.module}/.memory/github_app_private_key.sha"
  content         = module.github_app_private_key.checksum
  file_permission = "0600"
  depends_on      = [terraform_data.github_app_private_key]
}

resource "terraform_data" "github_app_private_key" {
  depends_on = [data.external.operator_tokens, cloudflare_workers_script.factory, terraform_data.shopup_token]

  triggers_replace = {
    checksum = module.github_app_private_key.checksum
  }

  provisioner "local-exec" {
    command     = "node --experimental-strip-types infra/scripts/put-worker-secret.ts GITHUB_APP_PRIVATE_KEY github_app_private_key"
    working_dir = abspath("${path.module}/..")
    environment = {
      TF_VAR_github_app_private_key = var.github_app_private_key
    }
  }
}

module "supabase_db_password" {
  source = "./modules/checksum"

  value    = random_password.database.result
  previous = fileexists("${path.module}/.memory/supabase_db_password.sha") ? file("${path.module}/.memory/supabase_db_password.sha") : ""
}

resource "local_file" "supabase_db_password" {
  filename        = "${path.module}/.memory/supabase_db_password.sha"
  content         = module.supabase_db_password.checksum
  file_permission = "0600"
  depends_on      = [terraform_data.supabase_db_password]
}

resource "terraform_data" "supabase_db_password" {
  depends_on = [data.external.operator_tokens, cloudflare_workers_script.factory, terraform_data.github_app_private_key]

  triggers_replace = {
    checksum = module.supabase_db_password.checksum
  }

  provisioner "local-exec" {
    command     = "node --experimental-strip-types infra/scripts/put-worker-secret.ts SUPABASE_DB_PASSWORD supabase_db_password"
    working_dir = abspath("${path.module}/..")
    environment = {
      TF_VAR_supabase_db_password = random_password.database.result
    }
  }
}

module "supabase_service_role_key" {
  source = "./modules/checksum"

  value    = data.supabase_apikeys.factory.service_role_key
  previous = fileexists("${path.module}/.memory/supabase_service_role_key.sha") ? file("${path.module}/.memory/supabase_service_role_key.sha") : ""
}

resource "local_file" "supabase_service_role_key" {
  filename        = "${path.module}/.memory/supabase_service_role_key.sha"
  content         = module.supabase_service_role_key.checksum
  file_permission = "0600"
  depends_on      = [terraform_data.supabase_service_role_key]
}

resource "terraform_data" "supabase_service_role_key" {
  depends_on = [data.external.operator_tokens, cloudflare_workers_script.factory, terraform_data.supabase_db_password]

  triggers_replace = {
    checksum = module.supabase_service_role_key.checksum
  }

  provisioner "local-exec" {
    command     = "node --experimental-strip-types infra/scripts/put-worker-secret.ts SUPABASE_SERVICE_ROLE_KEY supabase_service_role_key"
    working_dir = abspath("${path.module}/..")
    environment = {
      TF_VAR_supabase_service_role_key = data.supabase_apikeys.factory.service_role_key
    }
  }
}
