---
name: whatsapp-messaging
description: Send and read WhatsApp messages correctly — 24-hour service window, templates vs free-form, opt-in, replies, media, read receipts. Use whenever the user wants to message a customer, reply to a WhatsApp conversation, check what customers sent, or run a WhatsApp send.
---

# Messaging on WhatsApp

## The one rule that matters
You can send **free-form** messages (text, media, interactive, location) only within **24 hours of the customer's last message**. Outside that window, only an **APPROVED template** works. The server enforces this and returns `window_closed`.

Before writing to someone, call `contact_get`:
- `service_window_open: true`: send anything, until `service_window_expires_at`.
- `false`: pick an approved template (`template_list`) and send `message.type = "template"`.

## Sending
`message_send`:
- Always pass an `idempotency_key`, derived from what you're doing (e.g. `order-1042-shipped`). Retries then never double-send.
- `to` must be in full international format (`+14155550123`).
- Text: `{type:"text", text:"…"}`
- Template: `{type:"template", template_name, language, body_params}`. Use an array for `{{1}}` templates, or an object for named ones (`{first_name:"Jo"}`). Add `header_param` and `button_url_params` when the template has them. Check the template's variables with `template_get` first.
- Media: `media_upload` from a public URL gives a `media_id`, then send `{type:"image", media_id, caption}`.
- Reply in a thread: pass `reply_to` with the customer's `wamid`.

## Marketing needs consent
Marketing templates need a recorded opt-in, or you get `opt_in_required`.
- Record opt-in with `contact_record_opt_in` only when the person actually agreed, and give the `source`. Never invent consent to get past the error. Tell the user instead.
- Contacts who reply STOP are opted out automatically. Respect it.

## Limits
`account_get` shows the account's `limits`, today's `usage` and any `restrictions`. Check it before a bulk send.
- `rate_limited`: wait the `retry_after_seconds`, then continue at a steady pace.
- `daily_limit_reached`: stop and continue tomorrow. Replies to people who wrote in the last 24h aren't limited.
- `marketing_restricted`, `sending_restricted` or `templates_restricted`: the account sent to people who didn't want it, or kept submitting rejected templates. Tell the user the reason and when it lifts. Don't retry before then or try to work around it.

## Reading and replying
- New messages: use `events_poll` with your stored cursor and `types: ["message.received"]`, or `message_list` with a `wa_id` for one conversation.
- When you start working on a reply, call `message_mark_read` with `show_typing: true` so the customer sees you're on it.
- Delivery: `message.sent` → `message.delivered` → `message.read`. `message.failed` carries `errors`; read the `hint` on any tool error.

## Don't
- Don't blast many recipients in a tight loop. Quality drops, Meta flags the number, and marketing gets paused (`marketing_paused`).
- Don't send promotional content in a UTILITY template.
