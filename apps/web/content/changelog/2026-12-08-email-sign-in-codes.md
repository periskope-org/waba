---
title: Email sign-in codes arrive again
date: 2026-12-08
type: fixed
---

From December 7, asking for an email sign-in code at `/login` failed with a server error, and no code was sent. The mail service stopped accepting the credentials waba.cloud used to send from its support address.

waba.cloud now sends codes through a dedicated email delivery service, still from support@waba.cloud. Email sign-in has worked since December 8.

**How to use it:** nothing to do. If a code request failed for you, try again at `/login`. Google sign-in was not affected.
