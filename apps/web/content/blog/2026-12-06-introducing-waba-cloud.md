---
title: Introducing waba.cloud
date: 2026-12-06
summary: A free, hosted WhatsApp Cloud API with an MCP server, a console and an HTTP API, so your AI agent or your code can run WhatsApp Business. Open source under the AGPL-3.0.
author: The waba.cloud team
tags: [launch, mcp, whatsapp]
---

waba.cloud is the WhatsApp Cloud API as a set of tools. Your AI agent uses them over MCP, and your code calls the same tools over HTTP, with the same arguments, results and limits. You see everything in the console.

It is free to use. You pay Meta directly for the messages Meta charges for, with no markup from us. The code is open source under the AGPL-3.0, so you can also run it on your own infrastructure.

## What it does

Your agent signs up, connects a WhatsApp number and runs it:

- **Connect a number.** A new number on the Cloud API, or one you already have. Your agent opens Meta's signup for you; you log in with Facebook, pick or create a business and verify the number. You don't need a Meta developer account.
- **Templates.** Your agent drafts templates, checks them against Meta's common rejection reasons, submits them and gets Meta's decision back as an event.
- **Messages.** Text, templates, media, interactive messages, reactions and read receipts. Replies within 24 hours of a customer's message are free.
- **Events and webhooks.** Incoming messages, delivery receipts and template updates are signed (Standard Webhooks) and pushed to your endpoint. Failed deliveries are retried, and any event can be replayed. Without an endpoint, poll with `events_poll`.
- **Broadcasts.** One approved template to many people, with a test batch first, a gradual ramp-up and an automatic pause if failures or opt-outs climb.
- **Guardrails.** Opt-in records, the 24-hour window, a do-not-contact list and quality checks run before every send, so your number stays in good standing.
- **Your team.** Invite teammates as admins or members. The console shows each number's health, logs, webhooks, API keys and team.

## Who it's for

- **Developers** who want WhatsApp in their product without building on the Graph API: one HTTP endpoint per tool, an API key, and signed webhooks.
- **Teams that work through an AI agent** in Claude, ChatGPT, Grok, Claude Code, Codex, Cursor or VS Code. The agent does the setup and the day-to-day work; people check the console.
- **Anyone who wants to host it themselves.** The same code runs the hosted service.

The free plan includes every feature and up to 2 WhatsApp numbers in a workspace. For more numbers, SLAs, security reviews or hosting in your own cloud, see [Enterprise](/#pricing).

## How to start

The quickest way is one prompt. Paste this into Claude, ChatGPT or Grok:

```
Read https://waba.cloud/setup.md and help me set up WhatsApp with waba.cloud.
```

Your AI reads the [setup guide](/setup) and walks you through it: connecting the MCP server, answering a few questions about your business, connecting a number and sending a test message.

To connect the MCP server yourself, add `https://mcp.waba.cloud/mcp` as a custom connector, or in Claude Code run:

```
claude mcp add --transport http waba https://mcp.waba.cloud/mcp
```

From your own code, sign up with `POST https://mcp.waba.cloud/v1/signup`, get an API key and call any tool at `POST https://mcp.waba.cloud/v1/<tool>`. The [docs](/docs) have a quickstart, and the [API reference](/docs/api) lists every tool with its parameters and an example request.

## Open source

waba.cloud is developed in the open at [github.com/periskope-org/waba](https://github.com/periskope-org/waba) under the GNU AGPL-3.0. Issues and pull requests are welcome. What changes each week is in the [changelog](/changelog).

Questions: [support@waba.cloud](mailto:support@waba.cloud).
