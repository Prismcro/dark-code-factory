variable "project_id" {
  type = string
}

variable "environment" {
  type = string
}

variable "invoke_service_account_email" {
  type        = string
  description = "Runtime invocation identity email from bootstrap"
}

variable "state_bucket" {
  type        = string
  description = "OpenTofu state bucket from bootstrap output"
}

variable "models_config_path" {
  type    = string
  default = "../../../config/vertex-models.json"
}

variable "environments_config_path" {
  type    = string
  default = "../../../config/vertex-environments.json"
}