export const GUIDE = `# WhatsApp Business via MCP — agent guide

## Concepts
- **Account**: your login on this service. Holds WABAs, numbers, webhooks, API keys.
- **WABA**: a WhatsApp Business Account owned by the customer's Meta business portfolio. We act on it as a Meta Tech Provider.
- **Mode** (per number):
  - \`cloud_api\` — the number lives on the API only.
  - \`coexistence\` — the number stays in the WhatsApp Business app *and* works via the API. Messages sent from the app arrive as \`message.echo\` events. Limits: 20 msg/s, no business-profile edits via API, no groups/broadcast lists. The human must open the app at least every 14 days.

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

## Templates
- Validate with \`template_validate\` before \`template_create\`. Meta allows 100 creations/hour per WABA.
- Bodies must not start/end with a variable, adjacent variables are rejected, every variable needs an example.
- Promotional content is MARKETING, whatever you call it; Meta recategorises otherwise.
`;
