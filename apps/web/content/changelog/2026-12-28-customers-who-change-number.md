---
title: Messages follow customers who change their number
date: 2026-12-28
type: fixed
tools: [message_send, contact_get]
---

When a customer moves to a new WhatsApp number, Meta tells us the new one. `message_send` now sends to that new number, even if you pass the old one. Before this, those messages went to the old number and failed with Meta error 131026, "Message undeliverable".

Their chat history, opt-ins and do-not-contact entries stay with them. If someone else later gets the old number and writes to you, they're treated as a new customer.

**What's new in events:** `contact.identity_changed` now has the new number in `wa_id` and the old one in `previous_wa_id`.
