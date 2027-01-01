---
title: See when Meta hasn't activated a number yet
date: 2027-01-01
type: changed
tools: [phone_list, phone_get, setup_status, coex_sync]
---

Occasionally, connecting a WhatsApp Business app number finishes but Meta hasn't activated the number for the API, so it can't send or receive. Until now it just showed as connected, and the chat sync failed with "Account not registered".

`phone_list` and `phone_get` now include `meta_status`, Meta's own status for the number. Anything other than `CONNECTED` means it isn't ready. `setup_status` and `coex_sync` now explain what to do: disconnect in the WhatsApp Business app if it's listed there, then connect again.
