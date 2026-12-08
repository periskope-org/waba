# ───────────────────────────── Cloud Run ─────────────────────────────

locals {
  common_env = {
    NODE_ENV               = "production"
    PUBLIC_URL             = local.public_url
    PUBLIC_API_URL         = local.public_api_url
    SERVICE_NAME           = "waba.cloud"
    META_APP_ID            = var.meta_app_id
    META_ES_CONFIG_ID      = var.meta_es_config_id
    META_ES_COEX_CONFIG_ID = var.meta_es_coex_config_id
    META_COEX_ENABLED      = tostring(var.meta_coex_enabled)
    EMAIL_PROVIDER         = var.email_provider
    GMAIL_SENDER           = var.support_email
    GOOGLE_SERVICE_ACCOUNT = google_service_account.runtime.email
    EMAIL_FROM             = var.email_provider == "autosend" ? "waba.cloud <${var.autosend_from}>" : "waba.cloud <${var.support_email}>"
    EMAIL_REPLY_TO         = var.support_email
    OPERATOR_EMAIL         = var.support_email
    SIGNUP_MODE            = var.signup_mode
    AGENT_MODEL            = var.agent_model
    GOOGLE_VERTEX_PROJECT  = var.project_id
    # Client -> Google load balancer -> Cloud Run: the client IP is second from the right in X-Forwarded-For.
    TRUST_PROXY = "2"
  }
  secret_env = {
    DATABASE_URL              = "database-url"
    ENCRYPTION_KEY            = "encryption-key"
    META_WEBHOOK_VERIFY_TOKEN = "meta-webhook-verify"
    GMAIL_OAUTH_CLIENT        = "support-oauth-client"
    GMAIL_OAUTH_TOKEN         = "support-gmail-token"
  }
  services = {
    api = {
      name          = "waba-api"
      min           = 1 # always on: no cold start for MCP clients
      max           = 10
      cpu_idle      = true
      extra_env     = { ROLE = "api", RUN_WORKER_IN_PROCESS = "false" }
      extra_secrets = { ADMIN_TOKEN = "admin-token", GOOGLE_OAUTH_CLIENT_ID = "google-oauth-client-id", GOOGLE_OAUTH_CLIENT_SECRET = "google-oauth-client-secret" }
    }
    events = {
      name          = "waba-events"
      min           = 1 # the delivery worker must always run
      max           = 3
      cpu_idle      = false
      extra_env     = { ROLE = "events" }
      extra_secrets = {}
    }
  }
}

resource "google_cloud_run_v2_service" "svc" {
  for_each            = local.services
  name                = each.value.name
  location            = var.region
  ingress             = "INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER"
  deletion_protection = false

  template {
    service_account                  = google_service_account.runtime.email
    max_instance_request_concurrency = 80
    timeout                          = "60s"
    scaling {
      min_instance_count = each.value.min
      max_instance_count = each.value.max
    }
    volumes {
      name = "cloudsql"
      cloud_sql_instance { instances = [google_sql_database_instance.pg.connection_name] }
    }
    containers {
      image = var.image
      resources {
        limits            = { cpu = "1", memory = "512Mi" }
        cpu_idle          = each.value.cpu_idle
        startup_cpu_boost = true
      }
      volume_mounts {
        name       = "cloudsql"
        mount_path = "/cloudsql"
      }
      dynamic "env" {
        for_each = merge(local.common_env, each.value.extra_env)
        content {
          name  = env.key
          value = env.value
        }
      }
      dynamic "env" {
        for_each = merge(local.secret_env, each.value.extra_secrets, var.meta_app_secret_ready ? { META_APP_SECRET = "meta-app-secret" } : {}, var.email_provider == "autosend" ? { AUTOSEND_API_KEY = "autosend-api-key" } : {})
        content {
          name = env.key
          value_source {
            secret_key_ref {
              secret  = env.value
              version = "latest"
            }
          }
        }
      }
      startup_probe {
        http_get { path = "/healthz" }
        initial_delay_seconds = 2
        period_seconds        = 3
        failure_threshold     = 20
      }
      liveness_probe {
        http_get { path = "/healthz" }
        period_seconds = 30
      }
    }
  }

  depends_on = [google_secret_manager_secret_iam_member.runtime, google_secret_manager_secret_version.generated, google_project_iam_member.runtime]

  lifecycle {
    # CI deploys new images; Terraform owns everything else.
    ignore_changes = [template[0].containers[0].image, client, client_version]
  }
}

# Applies database migrations. The deploy workflow points it at the new image and runs it to completion
# before rolling the services, which don't migrate on boot in production (they refuse to start if behind).
resource "google_cloud_run_v2_job" "migrate" {
  name                = "waba-migrate"
  location            = var.region
  deletion_protection = false

  template {
    task_count = 1
    template {
      service_account = google_service_account.runtime.email
      max_retries     = 0
      timeout         = "600s"
      volumes {
        name = "cloudsql"
        cloud_sql_instance { instances = [google_sql_database_instance.pg.connection_name] }
      }
      containers {
        image   = var.image
        command = ["node", "--enable-source-maps", "dist/db/migrate.js"]
        resources {
          limits = { cpu = "1", memory = "512Mi" }
        }
        volume_mounts {
          name       = "cloudsql"
          mount_path = "/cloudsql"
        }
        env {
          name = "DATABASE_URL"
          value_source {
            secret_key_ref {
              secret  = local.secret_env.DATABASE_URL
              version = "latest"
            }
          }
        }
      }
    }
  }

  depends_on = [google_secret_manager_secret_iam_member.runtime, google_secret_manager_secret_version.generated, google_project_iam_member.runtime]

  lifecycle {
    ignore_changes = [template[0].template[0].containers[0].image, client, client_version]
  }
}

# Public through the load balancer only (ingress is internal + LB).
resource "google_cloud_run_v2_service_iam_member" "public" {
  for_each = google_cloud_run_v2_service.svc
  name     = each.value.name
  location = var.region
  role     = "roles/run.invoker"
  member   = "allUsers"
}
