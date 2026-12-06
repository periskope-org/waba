---
title: Business-level webhooks reach their WhatsApp Business Account
date: 2026-12-06
type: fixed
tools: [marketing_messages_status, message_get]
---

Meta sends some partner events, such as `MM_LITE_TERMS_SIGNED` and `PARTNER_APP_INSTALLED`, with the business id in `entry.id` and the WhatsApp Business Account in `waba_info.waba_id`. waba.cloud only looked at `entry.id`, so these events were dropped and Marketing Messages onboarding was never recorded. They now fall back to `waba_info.waba_id`.

Messages that Meta rejects at send time now also record when they failed.

**How to use it:** after the business accepts the Marketing Messages terms, `marketing_messages_status` shows it onboarded, and marketing templates go through the Marketing Messages API automatically.
