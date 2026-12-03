# ───────────────────────────── Next.js frontends ─────────────────────────────
# waba-web: the website, sign-in and console at waba.cloud. waba-docs: waba.cloud/docs.
# They hold no secrets and no database access: the console reads and writes through the API.

locals {
  fronts = {
    web = {
      name  = "waba-web"
      image = var.web_image
      min   = 1 # keep the home page warm
      env   = { API_ORIGIN = "https://${var.api_domain}" }
    }
    docs = {
      name  = "waba-docs"
      image = var.docs_image
      min   = 0
      env   = {}
    }
  }
}

resource "google_service_account" "front" {
  account_id   = "waba-front"
  display_name = "waba.cloud website and docs (no data access)"
}

resource "google_cloud_run_v2_service" "front" {
  for_each            = local.fronts
  name                = each.value.name
  location            = var.region
  ingress             = "INGRESS_TRAFFIC_INTERNAL_LOAD_BALANCER"
  deletion_protection = false

  template {
    service_account                  = google_service_account.front.email
    max_instance_request_concurrency = 80
    timeout                          = "30s"
    scaling {
      min_instance_count = each.value.min
      max_instance_count = 10
    }
    containers {
      image = each.value.image
      resources {
        limits            = { cpu = "1", memory = "512Mi" }
        cpu_idle          = true
        startup_cpu_boost = true
      }
      dynamic "env" {
        for_each = merge({ NODE_ENV = "production" }, each.value.env)
        content {
          name  = env.key
          value = env.value
        }
      }
    }
  }

  lifecycle {
    ignore_changes = [template[0].containers[0].image, client, client_version]
  }
}

resource "google_cloud_run_v2_service_iam_member" "front_public" {
  for_each = google_cloud_run_v2_service.front
  name     = each.value.name
  location = var.region
  role     = "roles/run.invoker"
  member   = "allUsers"
}
