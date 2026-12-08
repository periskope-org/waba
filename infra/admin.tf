# ───────────────────────────── admin.waba.cloud ─────────────────────────────
# The internal metrics dashboard (Cloud Run service `waba-dashboard`, built and deployed from the private repo
# periskope-org/waba-internal) on the shared load balancer, behind IAP. Only var.admin_users get through; the
# service itself accepts traffic from the load balancer only.

variable "admin_domain" {
  type    = string
  default = "admin.waba.cloud"
}

variable "admin_users" {
  description = "Google accounts allowed through IAP to the internal dashboard."
  type        = list(string)
  default     = ["user:bharat@hashlabs.dev"]
}

resource "google_compute_region_network_endpoint_group" "admin" {
  name                  = "waba-dashboard-neg"
  region                = var.region
  network_endpoint_type = "SERVERLESS"
  cloud_run { service = "waba-dashboard" }
}

resource "google_compute_backend_service" "admin" {
  name                  = "waba-dashboard-backend"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  protocol              = "HTTPS"
  security_policy       = google_compute_security_policy.edge.id
  backend { group = google_compute_region_network_endpoint_group.admin.id }
  iap { enabled = true }
  log_config {
    enable      = true
    sample_rate = 1
  }
}

resource "google_iap_web_backend_service_iam_member" "admin" {
  for_each            = toset(var.admin_users)
  web_backend_service = google_compute_backend_service.admin.name
  role                = "roles/iap.httpsResourceAccessor"
  member              = each.value
}

# Its own certificate, so adding the admin host never touches the waba.cloud / mcp.waba.cloud certificate.
resource "google_compute_managed_ssl_certificate" "admin" {
  name = "waba-admin-cert"
  managed { domains = [var.admin_domain] }
  lifecycle { create_before_destroy = true }
}
