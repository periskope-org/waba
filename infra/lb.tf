# ───────────────────────────── Load balancer ─────────────────────────────

resource "google_compute_global_address" "lb" {
  name = "waba-lb"
}

locals {
  # Every Cloud Run service behind the load balancer: api, events, web.
  lb_services = merge(google_cloud_run_v2_service.svc, google_cloud_run_v2_service.front)

  # Paths on waba.cloud that the API server answers; everything else is the Next.js site.
  site_api_paths = [
    "/api/*",
    "/login/google", "/login/google/*",
    "/login/state.json", "/login/email.json", "/login/code.json", "/login/link",
    "/logout",
    "/status.json", "/status.md",
    "/llms.txt", "/index.md", "/setup.md", "/privacy.md", "/terms.md", "/docs.md",
    "/cookbook.md",
    # The canonical MCP server, HTTP API and OAuth (PUBLIC_API_URL). mcp.waba.cloud serves the same, as an alias.
    "/mcp", "/mcp/*",
    "/v1/*",
    "/authorize", "/token", "/register", "/revoke",
    "/oauth/*",
    "/.well-known/oauth-authorization-server", "/.well-known/oauth-authorization-server/*",
    "/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/*",
  ]
}

resource "google_compute_region_network_endpoint_group" "neg" {
  for_each              = local.lb_services
  name                  = "${each.value.name}-neg"
  region                = var.region
  network_endpoint_type = "SERVERLESS"
  cloud_run { service = each.value.name }
}

resource "google_compute_security_policy" "edge" {
  name = "waba-edge"
  type = "CLOUD_ARMOR"

  rule {
    action      = "throttle"
    priority    = 100
    description = "Signup and sign-in: 20 requests a minute per IP"
    match {
      expr { expression = "request.path.startsWith('/v1/signup') || request.path == '/mcp/signup' || request.path.startsWith('/oauth/login') || request.path.startsWith('/oauth/verify') || request.path == '/register'" }
    }
    rate_limit_options {
      conform_action = "allow"
      exceed_action  = "deny(429)"
      enforce_on_key = "IP"
      rate_limit_threshold {
        count        = 20
        interval_sec = 60
      }
    }
  }

  rule {
    action      = "throttle"
    priority    = 1000
    description = "Everything else: 1200 requests a minute per IP (Meta webhooks are exempt)"
    match {
      expr { expression = "!request.path.startsWith('/webhooks/meta')" }
    }
    rate_limit_options {
      conform_action = "allow"
      exceed_action  = "deny(429)"
      enforce_on_key = "IP"
      rate_limit_threshold {
        count        = 1200
        interval_sec = 60
      }
    }
  }

  rule {
    action   = "allow"
    priority = 2147483647
    match {
      versioned_expr = "SRC_IPS_V1"
      config { src_ip_ranges = ["*"] }
    }
    description = "default"
  }
}

resource "google_compute_backend_service" "svc" {
  for_each              = google_compute_region_network_endpoint_group.neg
  name                  = "${local.lb_services[each.key].name}-backend"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  protocol              = "HTTPS"
  security_policy       = google_compute_security_policy.edge.id
  backend { group = each.value.id }
  log_config {
    enable      = true
    sample_rate = 1
  }
}

resource "google_compute_url_map" "https" {
  name            = "waba-https"
  default_service = google_compute_backend_service.svc["api"].id
  host_rule {
    hosts        = [var.api_domain]
    path_matcher = "main"
  }
  host_rule {
    hosts        = [var.site_domain]
    path_matcher = "site"
  }
  host_rule {
    hosts        = [var.admin_domain]
    path_matcher = "admin"
  }
  path_matcher {
    name            = "admin"
    default_service = google_compute_backend_service.admin.id
  }
  path_matcher {
    name            = "main"
    default_service = google_compute_backend_service.svc["api"].id
    path_rule {
      paths   = ["/webhooks/meta", "/webhooks/meta/*"]
      service = google_compute_backend_service.svc["events"].id
    }
  }
  path_matcher {
    name            = "site"
    default_service = google_compute_backend_service.svc["web"].id
    path_rule {
      paths   = ["/webhooks/meta", "/webhooks/meta/*"]
      service = google_compute_backend_service.svc["events"].id
    }
    path_rule {
      paths   = local.site_api_paths
      service = google_compute_backend_service.svc["api"].id
    }
  }
}

resource "google_compute_managed_ssl_certificate" "certs" {
  name = "waba-certs-v1"
  managed { domains = [var.site_domain, var.api_domain] }
  lifecycle { create_before_destroy = true }
}


resource "google_compute_target_https_proxy" "https" {
  name             = "waba-https"
  url_map          = google_compute_url_map.https.id
  ssl_certificates = [google_compute_managed_ssl_certificate.certs.id, google_compute_managed_ssl_certificate.admin.id]
}

resource "google_compute_global_forwarding_rule" "https" {
  name                  = "waba-https"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  ip_address            = google_compute_global_address.lb.id
  port_range            = "443"
  target                = google_compute_target_https_proxy.https.id
}

resource "google_compute_url_map" "redirect" {
  name = "waba-http-redirect"
  default_url_redirect {
    https_redirect         = true
    redirect_response_code = "MOVED_PERMANENTLY_DEFAULT"
    strip_query            = false
  }
}

resource "google_compute_target_http_proxy" "redirect" {
  name    = "waba-http-redirect"
  url_map = google_compute_url_map.redirect.id
}

resource "google_compute_global_forwarding_rule" "http" {
  name                  = "waba-http"
  load_balancing_scheme = "EXTERNAL_MANAGED"
  ip_address            = google_compute_global_address.lb.id
  port_range            = "80"
  target                = google_compute_target_http_proxy.redirect.id
}
