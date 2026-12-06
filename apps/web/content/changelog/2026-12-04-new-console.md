---
title: A new console at waba.cloud/app
date: 2026-12-04
type: added
tools: [console_login_link]
links:
  - title: Log in
    url: /login
---

The console has moved to the website and has a new design. Sign in at `/login` with Google or an email code, and you land in `/app`.

- **Home** shows anything that needs your attention, setup progress, the last 24 hours of traffic and your numbers.
- **Logs** cover messages, webhook deliveries, activity and API requests.
- Broadcasts, webhooks, API keys, the do-not-contact list, team and account each have a page.

The console is for seeing what your agent does; the agent does the work.

**How to use it:** an agent can open the console for a person by calling `console_login_link` and giving them the link, which signs them straight in.

Agents still read every public page as Markdown, with `Accept: text/markdown`, `?format=md`, a `.md` URL or `/llms.txt`.
