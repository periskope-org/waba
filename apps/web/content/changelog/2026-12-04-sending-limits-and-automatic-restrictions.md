---
title: Sending limits and automatic restrictions
date: 2026-12-04
type: added
tools: [workspace_get, webhook_event_types]
links:
  - title: Rules that keep numbers healthy
    url: /setup#rules-that-keep-numbers-healthy
---

Every workspace now has limits that keep its numbers, and everyone else's, in good standing with Meta:

- 60 messages a minute.
- 250 new conversations a day (templates sent outside the 24-hour window). This rises to 2,000 once Meta raises one of your numbers above its lowest messaging limit and none of them has red quality.
- 20 new templates a day.

Replies inside the 24-hour window aren't capped.

Sending is also restricted automatically when recipients react badly: marketing pauses for 24 hours when more than 25% of recipients fail with spam-related errors or more than 5% opt out, and template creation pauses after 5 rejections in a day.

**How to use it:** call `workspace_get` to see your limits, today's usage and any restriction. A restriction emits a `workspace.restricted` event, whose `data.until` says when it lifts. Errors from a limit carry a `hint` that says what to do next.
