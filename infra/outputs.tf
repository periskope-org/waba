output "lb_ip" {
  description = "Point waba.cloud and mcp.waba.cloud A records here (Cloudflare: DNS only, grey cloud)."
  value       = google_compute_global_address.lb.address
}

output "runtime_service_account" {
  value = google_service_account.runtime.email
}

output "runtime_client_id" {
  description = "Google Workspace admin: authorize this client ID for https://www.googleapis.com/auth/gmail.send (domain-wide delegation)."
  value       = google_service_account.runtime.unique_id
}

output "github_wif_provider" {
  value = google_iam_workload_identity_pool_provider.github.name
}

output "github_deployer" {
  value = google_service_account.deployer.email
}

output "meta_webhook_callback" {
  value = "https://${var.api_domain}/webhooks/meta"
}

output "image_repo" {
  value = local.repo_url
}
