---
title: Connect numbers that already have a two-step PIN
date: 2026-12-05
type: added
tools: [onboarding_status, phone_register]
---

You can now connect a number that's already on the WhatsApp Cloud API, from your own app or another provider. Before, registration failed with Meta error 133005 because the number already had a two-step verification PIN, and the console only said "Number not registered yet".

- Onboarding now returns `needs_pin: true` and records a `phone_needs_pin` step when the number has a PIN.
- In the console, a dialog asks for the PIN right after signup, the number's page shows a PIN form until it's registered, and the number shows "Needs PIN".
- A wrong PIN returns a clear `pin_mismatch` error.

**How to use it:** when `onboarding_status` shows `needs_pin`, ask the person for the number's current two-step PIN and call `phone_register` with it. The PIN is stored encrypted.
