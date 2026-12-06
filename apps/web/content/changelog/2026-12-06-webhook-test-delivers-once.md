---
title: webhook_test delivers once, and approved templates have no rejection reason
date: 2026-12-06
type: fixed
tools: [webhook_test, template_list, template_get]
---

- `webhook_test` could deliver the same test event twice, with the same `webhook-id`, because the delivery worker picked it up at the same time. It now takes the delivery first; if the worker already has it, you get the worker's attempt.
- Meta's template list returns `rejected_reason: "NONE"` for approved templates. Template sync stored that as a reason. It's now `null`, as it already was for templates updated by webhook.
- Approval cards in the console read "an image message", not "a image message".

**How to use it:** treat a `null` `rejected_reason` as "not rejected" in `template_list` and `template_get`.
