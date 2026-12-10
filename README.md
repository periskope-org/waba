# waba

[![periskope-org/waba MCP server](https://glama.ai/mcp/servers/periskope-org/waba/badges/score.svg)](https://glama.ai/mcp/servers/periskope-org/waba)

Open-source, agent-native WhatsApp Business Platform. Hosted free at **[waba.cloud](https://waba.cloud)** (MCP server: `https://waba.cloud/mcp`, HTTP API: `https://waba.cloud/v1/<tool>`; the older `https://mcp.waba.cloud` host keeps working), or self-host it with your own Meta app. There is no dashboard: the product is a **remote MCP server** plus a **plugin** for Claude (Claude Code, claude.ai, Cowork) and OpenAI (ChatGPT, Codex). An AI agent can sign up and run the whole WABA lifecycle:

- **Signup**: email code, by OAuth (connectors) or by the public signup MCP (headless agents get an API key).
- **Onboarding**: hosted Embedded Signup for **Cloud API** or **Coexistence** (WhatsApp Business app and API on one number).
- **Numbers**: status, quality, messaging limit, verification, registration and two-step PIN, business profile, Coexistence sync.
- **Templates**: pre-flight lint against Meta's common rejection reasons, then submit, track, edit and delete.
- **Messaging**: text, templates, media, interactive, reactions and read receipts. Policy is enforced server-side: the 24-hour window, marketing opt-in, quality pause and idempotency.
- **Events and webhooks**: every Meta webhook is stored, normalised into a per-account event stream, and fanned out to customer endpoints. Delivery is signed (Standard Webhooks) and retried for about 3 days. You also get a delivery log, replay, pause and resume, secret rotation, and auto-disable for dead endpoints. Agents without a URL use `events_poll`.

The hosted service runs as a **Meta Tech Provider** (Periskope). Customers own their WABAs and pay Meta directly. We hold their business tokens (AES-256-GCM at rest) and never pass a client's token through to Meta.

```
Agent ──MCP (Streamable HTTP, OAuth 2.1 / API key)──► /mcp ─► core ─► Graph API v27
                                                                │
Meta ──webhooks──► /webhooks/meta ─► meta_webhook_log ─► events ─► webhook_deliveries ─► customer endpoints
                                                               └──► events_poll
```

## Layout
| Path | What |
|---|---|
| `src/core/` | Domain logic: accounts, onboarding/numbers (`waba.ts`), templates, messages, events, webhooks, Meta ingest |
| `src/meta/graph.ts` | Graph API client with Meta error codes mapped to agent hints |
| `src/auth/oauth.ts` | OAuth 2.1 AS: PKCE, CIMD + DCR, refresh rotation with reuse detection, RFC 9207 `iss`, API keys |
| `src/mcp/` | Tool surface (46 tools, all annotated), resources, prompts |
| `src/http/` | Express app: MCP, OAuth pages, hosted Embedded Signup page, Meta webhook receiver, small REST |
| `plugin/` | One plugin, three manifests (Claude Code, Codex/OpenAI, portable) + 4 skills |
| `docs/platform-notes.md` | Verified Meta/MCP facts this code depends on |

## Run locally
```bash
cp .env.example .env            # set ENCRYPTION_KEY=$(openssl rand -base64 32)
npm install
npm run dev                     # embedded PGlite, codes printed to the log
npm test                        # set TEST_DATABASE_URL to also run against real Postgres
```
Production: Postgres (`DATABASE_URL`), `EMAIL_PROVIDER=resend`, HTTPS `PUBLIC_URL`. Set `PUBLIC_API_URL` to advertise MCP, OAuth and the HTTP API on another host that routes to this server (the hosted service uses `PUBLIC_URL=https://mcp.waba.cloud` for Meta and `PUBLIC_API_URL=https://waba.cloud`); both hosts keep serving them. Below, `${API}` is `PUBLIC_API_URL`, or `PUBLIC_URL` when unset. `docker compose up` runs Postgres, the web node and a separate webhook worker (`RUN_WORKER_IN_PROCESS=false` on web nodes; workers scale horizontally with `SKIP LOCKED`).

## Guided setup and the do-not-contact list

- `setup_status` builds the setup checklist from live data: the interview (`setup_profile_set`), connecting a number through Meta, registration, receiving events, business profile, payment method, business verification, display name, contacts and consent, templates and a test message. Each step says who does it (agent, human or Meta) and how. Steps we can't observe can be confirmed with `setup_step_confirm`. The console home shows the same checklist until setup is complete.
- Each workspace has one do-not-contact list, shared by all its numbers (`suppressions` table). STOP-style replies and Meta error 131050 add people automatically; START lifts a STOP the person sent. `suppression_add` / `suppression_remove` / `suppression_list` manage it, `contact_import_opt_ins` imports consent (skipping listed people), and `contact_erase` handles deletion requests.
- Sends to listed people fail with `do_not_contact`. `override_suppression_reason` lets a send through; every override is in the activity log and the console flags it.

## Broadcasts

`broadcast_create` drafts one approved template for many people and returns a preflight: who will be skipped, how long it takes at the daily limit, and what Meta bills. `broadcast_add_recipients` takes up to 5,000 per call (100,000 max), and `broadcast_start` starts it now or at a scheduled time. The server then:

- sends a test batch (by default 5% of the list, 20 to 100 people), waits (15 minutes by default), and continues, or pauses for approval with `approve_after_test`;
- ramps from 10 a minute, doubling every 10 minutes, up to the account's per-minute limit, and carries on the next day when it hits the daily limit;
- sends each person's message through the normal send path, so the do-not-contact list, opt-in rule and restrictions apply;
- pauses itself when failures or opt-outs pass the broadcast's rules, or the number is flagged, and emits `broadcast.*` events.

The engine runs on the events role (or in-process in dev) next to the webhook dispatcher. It is safe on several nodes: recipients are claimed with `FOR UPDATE SKIP LOCKED` and every send has an idempotency key.

## Usernames and the Marketing Messages API

- **Usernames and user ids.** WhatsApp gives every customer a user id scoped to the business (for example `US.13491208655302741918`). People with a username may not share their phone number. We store the user id next to the phone and link the two whenever WhatsApp shows both. History, the do-not-contact list and erasure follow either id. `message_send` accepts a user id. Authentication templates still need a phone number.
- **Marketing Messages API.** `marketing_messages_status` and `marketing_messages_onboard` (which emails the business admins the terms). Once a WABA is onboarded, MARKETING templates go to `/marketing_messages`, and everything else stays on `/messages`. If Cloud API refuses marketing (error 131063), the send is retried there. Link taps arrive as `message.link_clicked`.

## Brand assets

Logos are in `public/brand`, served at `/brand/...`:

- `logo-color-{1024,512,192}.png`: the app icon (white bubble with a cloud on green). `mark.png` is the small in-page version.
- `logo-mono-{black,white}-{1024,512,128}.png`: the one-colour version on a transparent background, for light and dark surfaces.
- `favicon.ico`, `favicon-32.png` and `apple-touch-icon.png` (also served at `/favicon.ico` and `/apple-touch-icon.png`).

## Console
Sign in at `/login` (on the site host, e.g. waba.cloud) with an email code, or with Google when `GOOGLE_OAUTH_CLIENT_ID` and `GOOGLE_OAUTH_CLIENT_SECRET` are set (authorized redirect URI: `https://<site>/login/google/callback`). The console at `/app` shows each number's status and guardrails, logs (messages, webhook deliveries, activity, API requests), webhooks, API keys and connected AI apps, team and account. Roles: owner, admin (manages keys, webhooks, team), member (read-only, sees message content). API request bodies are kept 7 days with message text masked unless revealed (audit-logged); rows 30 days.

## Hosted deployment
waba.cloud runs on Google Cloud: Cloud Run (`waba-api` and `waba-events`, one image with `ROLE=api|events`), Cloud SQL Postgres and a global HTTPS load balancer with Cloud Armor. Terraform and the runbook are in [infra/](infra/README.md). The website at `/` is served as markdown to agents (`Accept: text/markdown`, `/index.md`, `/llms.txt`).

## Meta app setup
1. **WhatsApp → Configuration → Webhook**:
   - Callback: `${PUBLIC_URL}/webhooks/meta`
   - Verify token: `META_WEBHOOK_VERIFY_TOKEN`
   - Subscribe to: `messages`, `message_template_status_update`, `template_category_update`, `message_template_quality_update`, `phone_number_quality_update`, `phone_number_name_update`, `account_update`, `account_review_update`, `account_alerts`, `business_capability_update`, `history`, `smb_app_state_sync`, `smb_message_echoes`.
2. **Facebook Login for Business**: create an Embedded Signup configuration and set `META_ES_CONFIG_ID`. Optionally create a second one for Coexistence (`META_ES_COEX_CONFIG_ID`); otherwise `featureType: whatsapp_business_app_onboarding` is sent on the same config.
3. Allowed domains for the JS SDK: add `PUBLIC_URL`'s host.

## Connect an agent
| Surface | How |
|---|---|
| Claude Code | `claude plugin marketplace add periskope-org/waba` then `claude plugin install waba@periskope` (OAuth on first use). Set `WABA_MCP_URL` if not using the default host. |
| claude.ai / Cowork | Settings → Connectors → Add custom connector → `${API}/mcp` |
| ChatGPT / Codex | Plugin from `plugin/` (`.codex-plugin/plugin.json`), or in `~/.codex/config.toml`: `[mcp_servers.whatsapp] url = "${API}/mcp"` then `codex mcp login whatsapp` |
| OpenAI Responses API | `{"type":"mcp","server_label":"whatsapp","server_url":"${API}/mcp","authorization":"<api key>"}` |
| Any headless agent | Call `signup_start` / `signup_verify` on `${API}/mcp/signup` (or `POST /v1/signup`, `/v1/signup/verify`) → API key → `Authorization: Bearer wk_live_…` on `/mcp` |

## Webhooks for customers
Payload: `{ id, cursor, type, created_at, account_id, waba_id, phone_number_id, data }`.

Headers:
- `webhook-id`
- `webhook-timestamp`
- `webhook-signature: v1,<base64>`: HMAC-SHA256 with the base64-decoded `whsec_` secret over `"{id}.{timestamp}.{body}"`. During rotation, two signatures are sent for 24 hours.
- Also: `x-event-type`, `x-delivery-id`, `x-delivery-attempt`.

Delivery is at least once and not strictly ordered. Retries: 10s, 1m, 5m, 30m, 2h, 5h, 10h, 24h, 24h.

## Abuse controls
The hosted service enforces per-account limits (messages per minute, new conversations per day, templates per day), restricts marketing automatically when recipients fail or opt out at high rates, and gives operators kill switches through an admin API. Agents see limits, usage and any restriction in `workspace_get`. Details and the admin API: [docs/operations.md](docs/operations.md).

## Self-hosting
You need your own Meta app with WhatsApp, Tech Provider (or Solution Partner) status, and an Embedded Signup configuration. Follow **Meta app setup** above, set the env vars in `.env.example`, and point `plugin/.mcp.json` at your host with `WABA_MCP_URL`.

## Contributing and security
Issues and PRs are welcome. See [CONTRIBUTING.md](CONTRIBUTING.md): run `npm run typecheck && npm test`, and sign the [CLA](CLA.md) on your first pull request. Please report vulnerabilities privately, as described in [SECURITY.md](SECURITY.md), not in public issues.

How data is stored, named, migrated and retained: [docs/data-model.md](docs/data-model.md).

## License
[GNU AGPL-3.0](LICENSE). You can use, change and self-host it freely. If you run a modified version as a network service, you must offer your users the source of your version.

WhatsApp and Meta are trademarks of Meta Platforms, Inc. This project is not affiliated with or endorsed by Meta.

## Not done yet
- MCP Apps UI (e.g. an onboarding card rendered inline in Claude/ChatGPT)
- Retention jobs for `events`, `meta_webhook_log` and `webhook_attempts`
- KMS envelope encryption
- Resumable-upload helper for media template headers
- Plugin icon and privacy/terms URLs
