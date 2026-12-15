resource "cloudflare_workers_script" "factory" {
  account_id     = var.cloudflare_account_id
  script_name    = "dark-code-factory"
  main_module    = "worker.js"
  content_file   = "${path.module}/worker.js"
  content_sha256 = filesha256("${path.module}/worker.js")
  keep_bindings  = ["secret_text"]

  # supabase/supabase 1.11.0 exposes the project ref as id, not an API URL.
  bindings = [{
    name = "SUPABASE_URL"
    type = "plain_text"
    text = "https://${supabase_project.factory.id}.supabase.co"
  }]
}
