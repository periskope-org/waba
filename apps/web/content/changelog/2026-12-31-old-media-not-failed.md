---
title: Old photos no longer show up as failed messages
date: 2026-12-31
type: fixed
tools: [events_poll, webhook_create, message_list]
---

When you connect a WhatsApp Business app number, your recent chats are synced. Some of the older photos, files and voice messages may no longer be available from Meta. Each of those used to send you a `message.failed` event, even for messages your customer had sent, and could mark the message as failed.

Now `message.failed` only means a message couldn't be delivered. Media that Meta can no longer provide stays in the chat as a `media_placeholder`, and Meta's notice about it arrives as `meta.unhandled`.
