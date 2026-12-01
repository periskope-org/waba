variable "project_id" {
  type    = string
  default = "waba-cloud-prod"
}

variable "region" {
  type    = string
  default = "asia-south1"
}

variable "site_domain" {
  type    = string
  default = "waba.cloud"
}

variable "api_domain" {
  type    = string
  default = "mcp.waba.cloud"
}

variable "image" {
  type        = string
  description = "Container image for the first deploy; CI deploys later images."
}

variable "db_tier" {
  type    = string
  default = "db-g1-small"
}

variable "support_email" {
  type    = string
  default = "support@waba.cloud"
}

variable "signup_mode" {
  type    = string
  default = "invite"
}

variable "github_repo" {
  type    = string
  default = "periskope-org/waba"
}

# Meta app (fill in when ready, then apply).
variable "meta_app_id" {
  type    = string
  default = ""
}

variable "meta_es_config_id" {
  type    = string
  default = ""
}

variable "meta_es_coex_config_id" {
  type    = string
  default = ""
}

variable "meta_app_secret_ready" {
  type        = bool
  default     = false
  description = "Set true after adding a version to the meta-app-secret secret."
}
