# waba.cloud on Google Cloud.
#
#   Cloudflare DNS ─► global HTTPS load balancer (Cloud Armor) ─┬─► Cloud Run waba-api     (MCP, OAuth, site)
#                                                              └─► Cloud Run waba-events  (/webhooks/meta, delivery)
#                                                                        │
#                                                          Cloud SQL Postgres (via the Cloud SQL connector)
#
# Bootstrap (once): the project, billing link, enabled APIs and the state bucket were created with gcloud.
# See infra/README.md.

terraform {
  required_version = ">= 1.9"
  required_providers {
    google = { source = "hashicorp/google", version = "~> 7.0" }
    random = { source = "hashicorp/random", version = "~> 3.7" }
  }
  backend "gcs" {
    bucket = "waba-cloud-prod-tfstate"
    prefix = "prod"
  }
}

provider "google" {
  project = var.project_id
  region  = var.region
}

data "google_project" "this" {}

locals {
  repo_url   = "${var.region}-docker.pkg.dev/${var.project_id}/waba"
  public_url = "https://${var.api_domain}"
  # Advertised for MCP, OAuth and the HTTP API; public_url keeps serving them, and Meta's webhook stays there.
  public_api_url = "https://${var.site_domain}"
  sql_socket     = "/cloudsql/${google_sql_database_instance.pg.connection_name}"
}

# ───────────────────────────── Images ─────────────────────────────

resource "google_artifact_registry_repository" "waba" {
  repository_id = "waba"
  location      = var.region
  format        = "DOCKER"
  cleanup_policies {
    id     = "keep-recent"
    action = "KEEP"
    most_recent_versions { keep_count = 20 }
  }
  cleanup_policies {
    id     = "delete-old"
    action = "DELETE"
    condition { older_than = "2592000s" }
  }
}

# ───────────────────────────── Runtime identity ─────────────────────────────

# The console assistant runs Gemini on Vertex AI as the runtime service account (no API key).
resource "google_project_service" "aiplatform" {
  service            = "aiplatform.googleapis.com"
  disable_on_destroy = false
}

resource "google_service_account" "runtime" {
  account_id   = "waba-runtime"
  display_name = "waba runtime (Cloud Run)"
}

resource "google_project_iam_member" "runtime" {
  for_each = toset(["roles/cloudsql.client", "roles/cloudsql.instanceUser", "roles/logging.logWriter", "roles/monitoring.metricWriter", "roles/cloudtrace.agent", "roles/aiplatform.user"])
  project  = var.project_id
  role     = each.value
  member   = "serviceAccount:${google_service_account.runtime.email}"
}

# Gmail domain-wide delegation: the service signs its own delegation JWT (no key file).
resource "google_service_account_iam_member" "runtime_self_sign" {
  service_account_id = google_service_account.runtime.name
  role               = "roles/iam.serviceAccountTokenCreator"
  member             = "serviceAccount:${google_service_account.runtime.email}"
}

# ───────────────────────────── Database ─────────────────────────────

resource "google_sql_database_instance" "pg" {
  name                = "waba-pg"
  database_version    = "POSTGRES_17"
  region              = var.region
  deletion_protection = true
  settings {
    edition           = "ENTERPRISE"
    tier              = var.db_tier
    availability_type = "ZONAL"
    disk_autoresize   = true
    disk_size         = 10
    ip_configuration {
      ipv4_enabled = true # reached only through the Cloud SQL connector; no authorized networks
      ssl_mode     = "ENCRYPTED_ONLY"
    }
    backup_configuration {
      enabled                        = true
      point_in_time_recovery_enabled = true
      start_time                     = "20:30" # 02:00 IST
      backup_retention_settings { retained_backups = 14 }
    }
    maintenance_window {
      day  = 7
      hour = 21
    }
    insights_config { query_insights_enabled = true }
    database_flags {
      name  = "max_connections"
      value = "100"
    }
  }
}

resource "google_sql_database" "waba" {
  name     = "waba"
  instance = google_sql_database_instance.pg.name
}

resource "random_password" "db" {
  length  = 40
  special = false
}

resource "google_sql_user" "waba" {
  name     = "waba"
  instance = google_sql_database_instance.pg.name
  password = random_password.db.result
}

# ───────────────────────────── Secrets ─────────────────────────────

resource "random_bytes" "encryption_key" {
  length = 32
}

resource "random_password" "admin_token" {
  length  = 48
  special = false
}

resource "random_password" "meta_verify_token" {
  length  = 32
  special = false
}

locals {
  generated_secrets = {
    "database-url"        = "postgresql://${google_sql_user.waba.name}:${random_password.db.result}@localhost/${google_sql_database.waba.name}?host=${local.sql_socket}"
    "encryption-key"      = random_bytes.encryption_key.base64
    "admin-token"         = random_password.admin_token.result
    "meta-webhook-verify" = random_password.meta_verify_token.result
  }
}

resource "google_secret_manager_secret" "generated" {
  for_each  = local.generated_secrets
  secret_id = each.key
  replication {
    auto {}
  }
}

resource "google_secret_manager_secret_version" "generated" {
  for_each    = local.generated_secrets
  secret      = google_secret_manager_secret.generated[each.key].id
  secret_data = each.value
}

# Set by hand once the Meta app is ready:
#   printf %s "$SECRET" | gcloud secrets versions add meta-app-secret --data-file=- --project waba-cloud-prod
resource "google_secret_manager_secret" "meta_app_secret" {
  secret_id = "meta-app-secret"
  replication {
    auto {}
  }
}

# "Continue with Google": Periskope's Perisclaw web OAuth client (project periskope), shared with Perisclaw.
# The values are copied from perisclaw-main's sk_perisclaw_GOOGLE_CLIENT_ID / _SECRET:
#   gcloud secrets versions access latest --secret sk_perisclaw_GOOGLE_CLIENT_SECRET --project perisclaw-main \
#     | gcloud secrets versions add google-oauth-client-secret --data-file=- --project waba-cloud-prod
# Its redirect URIs must include https://waba.cloud/login/google/callback.
resource "google_secret_manager_secret" "google_oauth" {
  for_each  = toset(["google-oauth-client-id", "google-oauth-client-secret"])
  secret_id = each.key
  replication {
    user_managed {
      replicas {
        location = var.region
      }
    }
  }
}

import {
  for_each = toset(["google-oauth-client-id", "google-oauth-client-secret"])
  to       = google_secret_manager_secret.google_oauth[each.key]
  id       = "projects/${var.project_id}/secrets/${each.key}"
}

# support@waba.cloud's own Gmail OAuth client and refresh token (created by ops/support-mail/signin.mjs). Sign-in
# codes are sent with these: domain-wide delegation stopped covering support@ when it became its own account.
data "google_secret_manager_secret" "support_mail" {
  for_each  = toset(["support-oauth-client", "support-gmail-token"])
  secret_id = each.key
}

resource "google_secret_manager_secret_iam_member" "runtime" {
  for_each = merge(
    { for k, s in google_secret_manager_secret.generated : k => s.id },
    { for k, s in google_secret_manager_secret.google_oauth : k => s.id },
    { for k, s in data.google_secret_manager_secret.support_mail : k => s.id },
    { "meta-app-secret" = google_secret_manager_secret.meta_app_secret.id },
    var.email_provider == "autosend" ? { "autosend-api-key" = "projects/${var.project_id}/secrets/autosend-api-key" } : {},
  )
  secret_id = each.value
  role      = "roles/secretmanager.secretAccessor"
  member    = "serviceAccount:${google_service_account.runtime.email}"
}
