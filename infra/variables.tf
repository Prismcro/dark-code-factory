variable "cloudflare_account_id" {
  type = string
}

variable "region" {
  type = string
}

variable "supabase_organization_id" {
  type = string
}

variable "claude_api_key" {
  type      = string
  default   = ""
  sensitive = true
}

variable "shopup_token" {
  type      = string
  default   = ""
  sensitive = true
}

variable "github_app_private_key" {
  type      = string
  default   = ""
  sensitive = true
}

variable "github_owner" {
  type = string
}

variable "factory_repository" {
  type = string
}
