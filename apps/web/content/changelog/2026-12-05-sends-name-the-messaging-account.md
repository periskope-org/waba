---
title: Sends name the Messaging account to bill
date: 2026-12-05
type: fixed
tools: [message_send, message_mark_read]
---

With Meta's account model change, one number can belong to more than one WhatsApp Business Account, each billed separately. waba.cloud didn't say which one to bill, so Meta could pick an account our app can't use, and the send failed with error #10, "Viewer cannot access the provided Paid Message Account".

Messages, marketing messages and read receipts now send `messaging_account_id` set to the connected WhatsApp Business Account. Template management is unchanged.

**How to use it:** nothing to do. If you still see this error, its `hint` explains it: the number is still claimed by another account, and reconnecting won't fix it.
