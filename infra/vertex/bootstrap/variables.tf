variable "project_id" {
  type        = string
  description = "Google Cloud project for this environment"
}

variable "region" {
  type        = string
  default     = "us-central1"
  description = "Region for regional resources (state bucket location)"
}

variable "environment" {
  type        = string
  description = "GitHub environment name (dev or prod)"
}

variable "factory_repository" {
  type        = string
  description = "owner/name GitHub factory repository trusted for OIDC"
}

variable "github_workflow_file" {
  type        = string
  default     = "vertex-deploy.yml"
  description = "Workflow filename under .github/workflows/"
}