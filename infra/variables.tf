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

# 2 dedicated vCPUs, 8 GB: headroom over the shared-core db-g1-small we started on.
variable "db_tier" {
  type    = string
  default = "db-custom-2-8192"
}

variable "support_email" {
  type    = string
  default = "support@waba.cloud"
}

variable "signup_mode" {
  type    = string
  default = "open"
}

variable "github_repo" {
  type    = string
  default = "periskope-org/waba"
}

# Meta app "waba.cloud" (Hashlabs India Private Limited). Neither ID is secret: both appear in the signup page.
variable "meta_app_id" {
  type    = string
  default = "1654153253096700"
}

# Facebook Login for Business configuration "waba.cloud signup": WhatsApp Embedded Signup, Cloud API,
# a token that never expires, whatsapp_business_management + whatsapp_business_messaging.
# It serves coexistence too (the page passes featureType), so meta_es_coex_config_id can stay empty.
variable "meta_es_config_id" {
  type    = string
  default = "4546261808977897"
}

variable "meta_es_coex_config_id" {
  type    = string
  default = ""
}

# Numbers that stay on the WhatsApp Business app. Meta allows it once App Review grants advanced access to
# whatsapp_business_management and whatsapp_business_messaging; until then the console shows "coming soon".
variable "meta_coex_enabled" {
  type    = bool
  default = false
}

# The console assistant's model (provider:model-id). vertex runs on this project's Vertex AI with the
# runtime service account, so it needs no key.
variable "agent_model" {
  type    = string
  default = "vertex:gemini-3.8-flash"
}

variable "meta_app_secret_ready" {
  type        = bool
  default     = true
  description = "Set true after adding a version to the meta-app-secret secret."
}

variable "web_image" {
  description = "Image for the Next.js site and console (apps/web). CI deploys new ones."
  type        = string
  default     = "us-docker.pkg.dev/cloudrun/container/hello"
}


# Notification channels for alerts (projects/<project>/notificationChannels/<id>), created in the console:
# Monitoring → Alerting → Edit notification channels. Empty: incidents open in Cloud Monitoring but nobody is told.
variable "alert_channel_ids" {
  type = list(string)
  # Slack #waba-cloud-alerts (hashlabs workspace), connected 2026-12-06.
  default = ["projects/waba-cloud-prod/notificationChannels/4310461243162826585"]
}

variable "email_provider" {
  description = "How sign-in codes are sent: gmail (support@'s OAuth token) or autosend. Before autosend: add the autosend-api-key secret and verify autosend_from's domain in AutoSend."
  type        = string
  default     = "gmail"
  validation {
    condition     = contains(["gmail", "autosend"], var.email_provider)
    error_message = "email_provider must be gmail or autosend."
  }
}

variable "autosend_from" {
  description = "Sender address for AutoSend; its domain must be verified in AutoSend."
  type        = string
  default     = "hello@mail.waba.cloud"
}
