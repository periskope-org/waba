# Platform notes (verified 2026-12-01)

Facts the implementation depends on. Re-check when Meta or the MCP clients change.

## Meta WhatsApp Business Platform
- Graph API **v27.0** (Nov 2026). Docs: developers.facebook.com/documentation/business-messaging/whatsapp (append `.md`; index at `/llms.txt`).
- Embedded Signup: v2/v3 deprecated Oct 15 2026; default is v4. `FB.login({config_id, response_type:"code", override_default_response_type:true, extras:{setup:{}, featureType?}})`.
  - Coexistence (v4): `featureType: "whatsapp_business_app_onboarding"`; ends with `FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING`.
  - v5 (opt-in via `extras.version:"v5"`) enables coexistence by default and needs a verified number — not used yet.
  - `message` event from `*.facebook.com`: `{type:"WA_EMBEDDED_SIGNUP", event: FINISH|FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING|CANCEL|ERROR, data:{phone_number_id, waba_id, business_id, ...}}`.
  - The `code` expires in **5 minutes** → exchange immediately: `GET /oauth/access_token?client_id&client_secret&code`.
- Tech Provider post-onboarding: `POST /{waba}/subscribed_apps`; Cloud API numbers `POST /{pn}/register {messaging_product, pin}`; payment method is added by the customer in WhatsApp Manager (no API).
- Coexistence: **skip register**. Within 24h, once each: `POST /{pn}/smb_app_data {messaging_product:"whatsapp", sync_type:"smb_app_state_sync"|"history"}`. Webhooks `history`, `smb_app_state_sync`, `smb_message_echoes`, `account_update` (PARTNER_REMOVED, ACCOUNT_OFFBOARDED, ACCOUNT_RECONNECTED). Fixed 20 mps. No business-profile edits, no groups, no broadcast lists.
- Phone fields: `verified_name, display_phone_number, quality_rating, code_verification_status, status, throughput, name_status, platform_type, is_on_biz_app, whatsapp_business_manager_messaging_limit` (`messaging_limit_tier` deprecated; limits are per portfolio now).
- `request_code {code_method, language}`, `verify_code {code}`, 2FA `POST /{pn} {pin}`, profile `GET/POST /{pn}/whatsapp_business_profile`.
- Templates: create `POST /{waba}/message_templates {name, language, category, parameter_format, components}`; edit `POST /{template_id}` (APPROVED/REJECTED/PAUSED only; approved: 1/24h, 10/30d; category locked once approved); delete `DELETE /{waba}/message_templates?name=&hsm_id=`. 100 creates/hour/WABA.
- Webhooks: GET `hub.verify_token`/`hub.challenge`; POST `X-Hub-Signature-256: sha256=HMAC(app_secret, raw body)`; Meta retries 7 days → dedupe. Usernames/BSUIDs: `wa_id`/`from` may be absent → fall back to `user_id`/`from_user_id`.
- Pricing: per-message (PMP). Status webhook `pricing {billable, pricing_model:"PMP", type, category}`. Since Oct 1 2026 utility inside the service window is charged.

## MCP clients
- Claude (claude.ai/Desktop/Cowork): OAuth 2.1 + PKCE S256; prefers **CIMD** (`client_id_metadata_document_supported: true`, `token_endpoint_auth_methods_supported` incl. `none`), falls back to DCR. Callback `https://claude.ai/api/mcp/auth_callback`; Claude Code uses loopback `http://localhost:<any>/callback`. PRM `resource` must equal the MCP URL; first `authorization_servers` entry is used. Rotate refresh tokens; `invalid_grant` on bad refresh.
- ChatGPT/Codex: same MCP auth spec; CIMD client ids like `https://chatgpt.com/oauth/.../client.json`; redirect `https://chatgpt.com/connector_platform_oauth_redirect` (requires RFC 9207 `iss` in authorization responses). Every tool must set `readOnlyHint`, `destructiveHint`, `openWorldHint`.
- Tool results: always text + `structuredContent` when an `outputSchema` exists. UI via MCP Apps: `ui://` resources, mime `text/html;profile=mcp-app`, tool `_meta.ui.resourceUri` (alias `openai/outputTemplate`).
- Plugins: Claude Code `.claude-plugin/plugin.json` + `.mcp.json` + `skills/`; Codex `.codex-plugin/plugin.json` + `.mcp.json` + `skills/`; portable `plugin.json` (agent-plugins schema) + `mcp.json`.
