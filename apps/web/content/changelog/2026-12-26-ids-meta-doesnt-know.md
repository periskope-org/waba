---
title: Unknown media and message IDs return not_found
date: 2026-12-26
type: fixed
tools: [media_get, message_mark_read]
---

If Meta says a media ID or message ID doesn't exist on the number you used, `media_get` and `message_mark_read` now return `not_found` (404). Before this, they returned a server error. That made it look as if waba.cloud was having a problem.

Other Meta errors, such as an expired token, still return a server error.

**How to use it:** if you get `not_found`, pass the `phone_number_id` of the number that received the message or media. Media expires, and you can't fetch it after its number is disconnected.
