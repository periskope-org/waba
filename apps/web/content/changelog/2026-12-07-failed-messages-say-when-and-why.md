---
title: Failed messages say when they failed and what to do
date: 2026-12-07
type: added
tools: [message_get, message_list]
---

`message_get` and `message_list` now return `failed_at` for every message. Failed messages also include `error_hint`, a short explanation of Meta's error code and what to try next. It's the same hint the tools give when a call fails: for example, error 131026 says the recipient may not be on WhatsApp.

**How to use it:** after a send, check the message with `message_get`. If `status` is `failed`, read `error_hint` before retrying.
