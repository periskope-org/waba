---
name: whatsapp-templates
description: Draft, validate, submit, track and fix WhatsApp message templates (marketing, utility, authentication). Use when the user wants a new template, asks why a template was rejected, wants to edit or delete one, or needs to message a customer outside the 24h window.
---

# WhatsApp templates

## Draft
- **Category**: be honest. Anything promotional (offers, discounts, "check out", re-engagement) is **MARKETING**. Order, account and appointment updates the customer expects are **UTILITY**. One-time codes are **AUTHENTICATION**. Meta recategorises dishonest choices, and utility→marketing changes the price.
- **Name**: `lowercase_with_underscores`. A deleted approved name can't be reused for 30 days.
- **Variables**: prefer named ones (`{{first_name}}`). Don't start or end the body with a variable, don't put two variables next to each other, and keep plenty of fixed text.
- **Examples**: give a realistic example value for every variable, header variable and dynamic URL.
- Add a footer like "Reply STOP to opt out" on marketing templates.

## Validate, then submit
1. `template_validate`: fix every `error` and consider each `warning`.
2. Show the user the final text and get approval before submitting. Submissions count against Meta's 100 per hour per WABA.
3. `template_create`. Status is usually `PENDING`, sometimes `APPROVED` instantly.

## Track
- Watch for `template.status_updated` events, or call `template_get`. Review takes minutes, up to 24 hours.
- On `REJECTED`, read `rejected_reason` and the event's `details`:
  - Fix and resubmit with `template_edit` (components are replaced in full).
  - Or create a new template under a new name.
- On `PAUSED` or low quality (`template.quality_updated`), customers are blocking or reporting it. Soften the copy or target better. Don't just resend.

## Edit limits
- Approved templates allow 1 edit per 24 hours and 10 per 30 days. Their category can't change.
- Only APPROVED, REJECTED or PAUSED templates can be edited.
