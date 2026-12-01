---
name: whatsapp-onboarding
description: Connect a WhatsApp Business number to the user's account, via Cloud API or Coexistence (keep using the WhatsApp Business app). Use when the user wants to set up, connect, add, move or reconnect a WhatsApp number, or asks which mode to pick.
---

# Connect a WhatsApp number

The `whatsapp` MCP server does the Meta work. Your job is to pick the right mode with the user, hand them the link, and confirm the result.

## 1. Check the starting point
Call `account_get`. If a number is already connected, say which and ask whether they want another.

## 2. Pick the mode (ask; don't guess)
Explain in two lines and let the user choose:
- **Coexistence**: keep the WhatsApp Business app on the phone *and* use the API on the same number. Existing chats (up to 6 months) and contacts sync. Limits: 20 msg/s, no profile edits via API, no groups or broadcast lists, and the app must be opened at least every 14 days. Needs WhatsApp Business app 2.24.17 or newer.
- **Cloud API**: the number lives only on the API (higher throughput, full feature set). The number must not be active on another WhatsApp account. If it's on the consumer or Business app today, they'd have to delete that account first. Coexistence avoids that.

## 3. Start onboarding
Call `onboarding_start` with the mode. Give the user the `url` and the `human_steps`, and tell them:
- They must log in with the Facebook account that manages the business. You can't do this step for them.
- For Coexistence, keep the phone handy to approve in the WhatsApp Business app.

## 4. Wait for completion
Poll `onboarding_status` every 30–60 seconds (or watch `events_poll` for `onboarding.completed` / `onboarding.failed`). Don't poll faster. Status values:
- `pending`: the user hasn't finished. If it's been 10+ minutes, gently check in.
- `completed`: read `error`, which holds non-fatal warnings. For example, a Cloud API number that still needs verification: run `phone_request_code` → ask the user for the code → `phone_verify_code` → `phone_register`.
- `failed`, `cancelled` or `expired`: explain `error` in plain words and offer a fresh `onboarding_start`.

## 5. Wrap up
- Call `phone_get` and report the display name, quality rating and messaging limit.
- Remind Cloud API users to add a payment method in WhatsApp Manager (business.facebook.com/wa/manage). Templates outside the free window fail without one.
- Suggest next steps: a first template (the `whatsapp-templates` skill) and a way to receive messages (the `whatsapp-webhooks` skill).
