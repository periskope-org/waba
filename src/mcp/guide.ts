export const GUIDE = `# WhatsApp Business via MCP — agent guide

## Concepts
- **Account**: your login on this service. Holds WABAs, numbers, webhooks, API keys.
- **WABA**: a WhatsApp Business Account owned by the customer's Meta business portfolio. We act on it as a Meta Tech Provider.
- **Mode** (per number):
  - \`cloud_api\` — the number lives on the API only.
  - \`coexistence\` — the number stays in the WhatsApp Business app *and* works via the API. Messages sent from the app arrive as \`message.echo\` events. Limits: 20 msg/s, no business-profile edits via API, no groups/broadcast lists. The human must open the app at least every 14 days.

## Cookbooks\nPlaybooks for common jobs, as resources: \`waba://cookbook/campaigns\`, \`templates\`, \`formatting\`, \`number-health\`, \`replies\`, \`re-engagement\`. Read the matching one before a broadcast, a new template, or when quality slips.\n\n## Guided setup
- \`setup_status\` returns every setup step, derived from live data: who does it (agent / human / meta), its status (done, todo, waiting, skipped, not_needed) and \`how\`. Follow \`next\`.
- Start with the interview: ask what WhatsApp is for, which number (new, on the WhatsApp Business app, on personal WhatsApp, with another provider), country, business name/website, where contacts and consent come from, and the human's own number for a test. Save with \`setup_profile_set\`.
- Human-only steps: the Facebook login (onboarding link), adding a payment method in WhatsApp Manager (Meta bills them directly), business verification, fixing a declined display name. Give them the exact words in \`how\`; when they confirm, \`setup_step_confirm\`.
- Setup is done when a real message arrived on the human's phone.

## Do-not-contact list (one per workspace)
- Added automatically: STOP-style replies (several languages; not "cancel"), Meta error 131050 (the person turned off marketing in WhatsApp). START lifts a STOP the person sent.
- Add your own with \`suppression_add\` (scope marketing or all). \`contact_erase\` handles "forget me" requests.
- scope=marketing blocks marketing templates. scope=all blocks anything the business starts; replies inside a 24h window the customer opened stay allowed.
- Sends to listed people fail with \`do_not_contact\`. Overriding (\`override_suppression_reason\`) is possible but logged; repeated overrides cost quality rating and can get the number blocked.
- \`contact_import_opt_ins\` records consent collected elsewhere; it skips listed people.

## Lifecycle
1. \`onboarding_start\` → human opens link, logs into Facebook, picks/creates the business + WABA, adds the number.
2. We exchange the code, subscribe to webhooks, then register the number (cloud_api) or start contact + history sync (coexistence).
3. \`onboarding_status\` / \`onboarding.completed\` event.
4. The human adds a payment method in WhatsApp Manager (needed for templates outside the free window).

## Sending rules (enforced server-side)
- Free-form messages only within 24h after the customer's last message. Otherwise use an APPROVED template.
- Marketing templates need a recorded opt-in (\`contact_record_opt_in\`). Contacts who reply STOP are opted out automatically.
- Marketing pauses on a number Meta flags for low quality.
- Pass \`idempotency_key\` to make retries safe.

## Receiving
- \`events_poll\` with a stored cursor, or \`webhook_create\` for push delivery.
- Webhooks are signed per Standard Webhooks: verify \`webhook-signature\` = base64(HMAC-SHA256(secret, "{webhook-id}.{webhook-timestamp}.{body}")) with the base64-decoded part of \`whsec_…\`. Reject timestamps older than 5 minutes.
- Retries: 10s, 1m, 5m, 30m, 2h, 5h, 10h, 24h, 24h. Endpoints failing continuously for 3 days are disabled (re-enable with \`webhook_update status=active\`, then \`webhook_replay\`).
- Delivery is at-least-once and not strictly ordered; dedupe on \`webhook-id\` and order by \`cursor\`.

## Marketing Messages API
- Meta's Marketing Messages API sends marketing templates with engagement-based delivery and click reporting. Meta is retiring marketing on Cloud API: WABAs created from 2027-04-13 can't send it, and from 2027-10-13 it errors for everyone.
- \`marketing_messages_status\` shows where a WABA stands. \`marketing_messages_onboard\` emails the business admins the terms; the human accepts them in WhatsApp Manager.
- Once onboarded, MARKETING templates go through it automatically (utility, authentication and replies stay on Cloud API). Messages show \`sent_via: marketing_messages_api\`, and taps arrive as \`message.link_clicked\`.

## Usernames and user ids
- Every customer has a WhatsApp user id scoped to this business (\`user_id\`, e.g. \`US.13491208655302741918\`). People who adopt a username may stop sharing their phone number, so a message can arrive with \`user_id\` and no phone.
- \`from\` in \`message.received\` is the phone number when known, otherwise the user id. Send to either: \`message_send\` \`to\` takes a user id exactly as received.
- We link a person's phone and user id whenever WhatsApp shows both, so history and the do-not-contact list follow them. \`contact_get\` shows \`user_id\`, \`username\` and \`phone_known\`.
- Authentication templates need a phone number. To get one, add a request-contact-info button; \`contact.phone_shared\` fires when they share it. \`contact.identity_changed\` fires when WhatsApp regenerates someone's id.

## Templates
- Validate with \`template_validate\` before \`template_create\`. Meta allows 100 creations/hour per WABA.
- Bodies must not start/end with a variable, adjacent variables are rejected, every variable needs an example.
- Promotional content is MARKETING, whatever you call it; Meta recategorises otherwise.
`;
