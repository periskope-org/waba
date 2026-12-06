# Infrastructure: waba.cloud on Google Cloud

GCP project `waba-cloud-prod` ("waba cloud"), region `asia-south1`.

```
Cloudflare DNS (grey cloud) ─► global HTTPS load balancer + Cloud Armor
                                ├─ /webhooks/meta ─► Cloud Run waba-events  (Meta intake, delivery to customer webhooks; 1 instance always on)
                                └─ everything else ─► Cloud Run waba-api     (MCP, OAuth, onboarding pages, website; 1 instance always on)
                                                         │
                                          Cloud SQL Postgres 17 (waba-pg), through the Cloud SQL connector
```

One image, two roles (`ROLE=api` / `ROLE=events`). Secrets live in Secret Manager; Meta tokens, PINs and webhook secrets are also encrypted in the database with `ENCRYPTION_KEY`.

## Bootstrap (done once)

```bash
gcloud projects create waba-cloud-prod --name="waba cloud" --organization=83619352370
gcloud billing projects link waba-cloud-prod --billing-account=01CBA7-D0A9E8-745BB4
gcloud services enable run.googleapis.com sqladmin.googleapis.com secretmanager.googleapis.com \
  artifactregistry.googleapis.com compute.googleapis.com iamcredentials.googleapis.com iam.googleapis.com \
  cloudbuild.googleapis.com gmail.googleapis.com cloudresourcemanager.googleapis.com sts.googleapis.com --project waba-cloud-prod
gcloud storage buckets create gs://waba-cloud-prod-tfstate --project waba-cloud-prod --location asia-south1 --uniform-bucket-level-access
```

## Apply

```bash
cd infra && terraform init
terraform apply -var image=asia-south1-docker.pkg.dev/waba-cloud-prod/waba/waba:<tag>
```

After the first deploy, pushes to `main` deploy automatically (`.github/workflows/deploy.yml`) once CI passes. Terraform ignores the running image, so applying never rolls a deploy back.

## Manual steps

1. **DNS (Cloudflare):** A records for `waba.cloud` and `mcp.waba.cloud` pointing to `terraform output lb_ip`, **DNS only** (grey cloud). Google issues the certificates once these resolve (15–60 minutes).
2. **Email (Google Workspace admin):** Security → API controls → Domain-wide delegation → Add new. Client ID: `terraform output runtime_client_id`. Scope: `https://www.googleapis.com/auth/gmail.send`. The `support@waba.cloud` mailbox must exist.
3. **Meta app:** set `meta_app_id`, `meta_es_config_id` and `meta_es_coex_config_id` in `terraform.tfvars`, add the app secret, set `meta_app_secret_ready = true`, and apply:
   ```bash
   printf %s "$META_APP_SECRET" | gcloud secrets versions add meta-app-secret --data-file=- --project waba-cloud-prod
   ```
   In the Meta app, set the webhook callback to `terraform output meta_webhook_callback` and the verify token to:
   ```bash
   gcloud secrets versions access latest --secret meta-webhook-verify --project waba-cloud-prod
   ```
   Add `waba.cloud` and `mcp.waba.cloud` to the app domains and to Facebook Login's allowed domains for the JS SDK.
4. **Admin token** for `/admin` (see `docs/operations.md`):
   ```bash
   gcloud secrets versions access latest --secret admin-token --project waba-cloud-prod
   ```

## Cost (approximate, per month)

Cloud SQL `db-custom-2-8192` (2 dedicated vCPUs, 8 GB) with backups ~$130, load balancer ~$20, Cloud Armor ~$8, `waba-events` always on ~$45, `waba-api` one idle instance always on ~$15 plus use, uptime checks and alerts free at this volume. About $220–240.

## Alerts

`monitoring.tf` sets up uptime checks (website, API `/healthz`, and `/status.json`, which turns "down" when the
events role's own probes fail or webhook deliveries fall 15+ minutes behind, and "unknown" when it stops probing)
and alerts for failing checks, 5xx bursts, logged errors and database pressure. Alerts go to `alert_channel_ids`:
create the channel once in the console (Monitoring → Alerting → Edit notification channels), then add its id to
`terraform.tfvars` and apply.
