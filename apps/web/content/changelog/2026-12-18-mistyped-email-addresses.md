---
title: Mistyped email addresses get a clear error
date: 2026-12-18
type: fixed
---

Some mistyped addresses, such as one with two dots in a row, passed waba.cloud's check but couldn't receive mail. Asking for a sign-in code with one showed "Something went wrong".

The check now refuses a dot at the start or end of either part of the address, and two dots in a row. It applies to sign-in and to team invites. If an address still can't receive mail, sign-in answers with `invalid_email` and the message "That email address can't receive mail. Check it for typos."

**How to use it:** nothing to do. If you see this message, check the address and try again.
