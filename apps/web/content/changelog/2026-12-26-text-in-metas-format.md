---
title: message_send accepts text in Meta's format
date: 2026-12-26
type: changed
tools: [message_send]
---

`message_send` now accepts text messages in Meta's own format, `text: { body, preview_url }`, as well as a plain string. Before this, an agent that used Meta's format got a schema error back from Meta.

If the text is missing, empty or not a string, the call now fails straight away with `invalid_message` and shows the expected format. Nothing is stored or sent. Other message types haven't changed.

**How to use it:** send `{ type: "text", text: "Your message" }`, or `text: { body: "Your message", preview_url: true }` if your agent already uses Meta's format.
