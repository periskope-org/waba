---
title: Know when a customer plays your voice message
date: 2026-12-30
type: added
tools: [events_poll, webhook_create]
---

When a customer plays a voice message you sent, you now get a `message.played` event. Before this, it arrived as `meta.unhandled`.

Webhooks subscribed to `message.*` get the new event automatically. If your webhook lists its events one by one, add `message.played` to receive it. If you were reading these from `meta.unhandled`, switch to `message.played`; the data is the same.
