---
title: Connect a number in one click from the console
date: 2026-12-04
type: changed
tools: [onboarding_start, onboarding_status]
---

**Connect a number** in the console now asks what kind of number you're connecting, then opens Meta's signup window directly. There is no second tab with another "Continue with Facebook" button. Home refreshes on its own when the number is connected.

Signup attempts that Meta refuses, or that you close before finishing, are no longer left as `pending`. They're recorded as `failed`, with Meta's error code and message, or `cancelled`.

**How to use it:** agents still start with `onboarding_start`, which returns a link for the person to finish on Facebook. Poll `onboarding_status` and, if an attempt failed, read the reason to the person before starting again.
