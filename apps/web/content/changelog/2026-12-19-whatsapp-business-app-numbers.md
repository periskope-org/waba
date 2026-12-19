---
title: Connect a number you use in the WhatsApp Business app
date: 2026-12-19
type: added
links:
  - title: "Meta: onboard WhatsApp Business app users"
    url: https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users
---

You can now connect a number you already use in the WhatsApp Business app, and keep using the app on your phone. Meta calls this coexistence.

- Messages you send from the app arrive as `message.echo` events, so your agent sees both sides of each chat.
- Contacts are copied in. If you choose to share your chat history in the app, past 1:1 chats are copied in too, including photos and voice notes from the last two weeks. History covers chats since the app was last registered on that phone, up to 6 months. If the app was reinstalled or moved to a new phone, older chats aren't included.
- The number page shows how far contact and history sync have got.

Limits set by Meta: 20 messages per second, no business-profile changes through the API, no group chats or broadcast lists. Connecting unlinks every linked device; you can link most again, but WhatsApp for Windows and WearOS aren't supported. Open the app on your phone at least every 14 days, or Meta disconnects the number.

**How to use it:** you need your computer and your phone. In the console, choose to connect a number, then pick **WhatsApp Business app number**. In Facebook's window, enter the number; Facebook shows a code. On your phone, open the message from the official Facebook Business account, tap **Connect**, **Connect to the Business Platform** and **Confirm**, and choose whether to share your chat history. Then paste the code into Facebook's window and finish.
