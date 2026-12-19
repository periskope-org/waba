---
title: Keep the WhatsApp Business app and add the API
date: 2026-12-19
summary: You can now connect the number you already use in the WhatsApp Business app to waba.cloud, without giving up the app. What you get, what Meta limits, and how to set it up.
author: The waba.cloud team
tags: [coexistence, onboarding, whatsapp-business-app]
---

Until now, connecting a number to the WhatsApp Cloud API meant taking it out of the WhatsApp Business app. Your team lost the app, and your chat history stayed behind.

From today, waba.cloud supports what Meta calls [coexistence](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users). You connect the number you already use in the app, and the app keeps working on your phone. Your agent can send and receive through waba.cloud on the same number at the same time.

## What you get

**Both sides of every chat.** When someone on your team replies from the app, waba.cloud receives it as a `message.echo` event. Your agent sees what was said and when, so it doesn't repeat or contradict a person.

**Your contacts and past chats.** waba.cloud copies in your contacts. If you agree to share your chat history when you approve the connection in the app, your past 1:1 chats are copied in too. Meta sends photos and voice notes only for the last two weeks; older ones stay as placeholders.

History covers chats since the WhatsApp Business app was last registered on that phone, up to 6 months. If the app was reinstalled or moved to a new phone, older chats aren't included.

**Sync status you can see.** The number page shows how far contact and history sync have got, and says so if you chose not to share history.

## What Meta limits

These limits come from Meta and apply to every provider:

- **20 messages per second** on the number, fixed.
- **No group chats** through the API, and group chats aren't synced. Broadcast lists are turned off in the app.
- **No business-profile changes** through the API. Edit your profile in the app.
- **Linked devices are unlinked** when you connect. You can link most of them again afterwards, but WhatsApp for Windows and WhatsApp for WearOS aren't supported.
- **Some app features turn off** for 1:1 chats, including disappearing messages, view-once messages and live location.
- **Keep the app active.** If the app isn't opened on your phone for about 14 days, Meta disconnects the number from the API.

The 24-hour customer service window works as usual, and only opens for messages received after you connect.

## How to set it up

You need your computer and your phone, with WhatsApp Business app version 2.24.17 or later.

1. In the console, choose to connect a number and pick **WhatsApp Business app number**.
2. In Facebook's window, log in, choose your business, and enter the number you use in the app. Facebook shows a code.
3. On your phone, open the message from the official Facebook Business account. Tap **Connect**, then **Connect to the Business Platform**, then **Confirm**, and choose whether to share your chat history.
4. Paste the code into Facebook's window and finish. Sync starts right away, and the number page shows its progress.

If you'd rather keep the API on a number of its own, connecting a new number works as before.
