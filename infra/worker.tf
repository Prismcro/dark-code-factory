resource "cloudflare_workers_script" "factory" {
  account_id          = var.cloudflare_account_id
  script_name         = "dark-code-factory"
  main_module         = "worker.js"
  content_file        = "${path.module}/.build/worker.js"
  content_sha256      = filesha256("${path.module}/.build/worker.js")
  keep_bindings       = ["secret_text"]
  compatibility_date  = "2026-12-19"
  compatibility_flags = ["nodejs_compat"]
  observability = {
    enabled = true
    traces  = { enabled = true }
  }

  # supabase/supabase 1.11.0 exposes the project ref as id, not an API URL.
  bindings = [
    {
      name = "SUPABASE_URL"
      type = "plain_text"
      text = "https://${supabase_project.factory.id}.supabase.co"
    },
    {
      name = "PILOT_CONFIG"
      type = "plain_text"
      text = jsonencode(var.pilot_config)
    },
    {
      name       = "PILOT_QUEUE"
      type       = "queue"
      queue_name = cloudflare_queue.pilot.queue_name
    }
  ]
}

variable "pilot_config" {
  description = "Non-secret pilot routing settings. Pickup stays off unless enabled is true."
  type        = map(string)
  default     = {}
}

resource "cloudflare_queue" "pilot" {
  account_id = var.cloudflare_account_id
  queue_name = "dcf-shopup-pilot"
}

resource "cloudflare_queue" "pilot_dead_letter" {
  account_id = var.cloudflare_account_id
  queue_name = "dcf-shopup-pilot-dead-letter"
}

resource "cloudflare_queue_consumer" "pilot" {
  account_id        = var.cloudflare_account_id
  queue_id          = cloudflare_queue.pilot.queue_id
  type              = "worker"
  script_name       = cloudflare_workers_script.factory.script_name
  dead_letter_queue = cloudflare_queue.pilot_dead_letter.queue_name
  settings = {
    batch_size  = 1
    max_retries = 4
    retry_delay = 30
  }
}

resource "cloudflare_workers_cron_trigger" "pilot" {
  account_id  = var.cloudflare_account_id
  script_name = cloudflare_workers_script.factory.script_name
  schedules   = [{ cron = "*/2 * * * *" }]
}
