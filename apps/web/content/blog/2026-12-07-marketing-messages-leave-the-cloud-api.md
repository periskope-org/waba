---
title: Marketing messages leave the Cloud API on October 13, 2027
date: 2026-12-07
summary: Meta is moving WhatsApp marketing messages from the Cloud API to the Marketing Messages API. What changes, what waba.cloud already does for you, and the one step you need to take.
author: The waba.cloud team
tags: [meta, marketing-messages, templates]
---

On October 21, 2026, Meta [announced](https://developers.facebook.com/blog/post/2026/10/21/sunsetting-marketing-messages-on-the-cloud-api/) that marketing messages sent through the WhatsApp Cloud API will stop working on **October 13, 2027**. From then on, marketing templates go through the [Marketing Messages API for WhatsApp](https://developers.facebook.com/documentation/business-messaging/whatsapp/marketing-messages/) instead.

This post covers what changes, what waba.cloud already does, and what you need to do.

## What Meta is changing

- **Marketing templates move to a new endpoint.** The Marketing Messages API uses the same templates, phone numbers and billing as the Cloud API, but sends to `/<PHONE_NUMBER_ID>/marketing_messages` instead of `/messages`.
- **Two dates.** Meta's [Marketing Messages overview](https://developers.facebook.com/documentation/business-messaging/whatsapp/marketing-messages/overview) says new messaging accounts created on or after **April 13, 2027** can't send marketing through the Cloud API at all. Accounts created before then can keep doing so until **October 13, 2027**.
- **Reclassified templates count too.** If Meta reclassifies one of your utility templates as marketing, it has to go through the Marketing Messages API as well.
- **Everything else stays where it is.** Utility, authentication and service messages keep using the Cloud API.

Meta says most integrations take about two weeks to move. On waba.cloud, the integration part is already done.

## What waba.cloud already does

Once your WhatsApp Business Account has accepted the Marketing Messages API terms, waba.cloud sends every **MARKETING** template through `/marketing_messages`. Everything else stays on `/messages`. You keep calling `message_send` the same way, and the server picks the endpoint.

If the Cloud API refuses a marketing message because marketing is turned off for your account (Meta error 131063), waba.cloud retries it through the Marketing Messages API and sends later marketing messages straight there.

When someone taps a link or button in a marketing message sent this way, you get a `message.link_clicked` event with Meta's click details.

## What you need to do

Accept Meta's Marketing Messages API terms for each WhatsApp Business Account that sends marketing. You can't do this through the API: an admin of the business has to accept them.

1. Call `marketing_messages_status` to see whether the account is onboarded. It also tells you which endpoint marketing templates use today.
2. If it isn't onboarded, call `marketing_messages_onboard`. Meta emails the business admins a request to accept the terms. They can also accept them in WhatsApp Manager, under Account tools.
3. When they accept, you get a `whatsapp_account.marketing_messages_onboarded` event, and marketing templates switch to the new endpoint on their own.

Do this well before April 13, 2027 if you plan to set up new messaging accounts.

## A new error code from March 2027

Meta's [Marketing Messages changelog](https://developers.facebook.com/documentation/business-messaging/whatsapp/marketing-messages/changelog) (November 20, 2026) adds error **131066** from March 2027. Meta will return it when it holds back a marketing message because of the template's quality or price. Until now these cases came back as 131049, which keeps its meaning: Meta limits how many marketing messages each person gets.

waba.cloud explains 131066 when it happens, and `quality_report` warns you when too many marketing messages from a number are held back for this reason. If you see it, rewrite the template or use a different one rather than resending it unchanged. `template_list` shows each template's quality score.

## Checklist

- Run `marketing_messages_status` for each account that sends marketing.
- If it isn't onboarded, run `marketing_messages_onboard` and ask an admin to accept the terms.
- Watch `quality_report` for 131066 warnings from March 2027.
- Read Meta's [routing guide](https://developers.facebook.com/documentation/business-messaging/whatsapp/marketing-messages/route-template-messages) if you also send through other integrations.

Questions? See the [docs](/docs) or write to support@waba.cloud.
