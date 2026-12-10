---
title: Dropped database connections no longer stop the server
date: 2026-12-09
type: fixed
links:
  - title: Self-hosting
    url: https://github.com/periskope-org/waba#self-hosting
---

When Postgres closed an idle connection, the server process exited instead of opening a new connection. Requests in flight at that moment could fail while the process restarted.

The server now logs a warning and keeps running. The connection pool replaces the dropped connection on the next query.

**How to use it:** nothing to do on waba.cloud. If you self-host, update to the latest version. If the log shows a "Connection terminated unexpectedly" warning, the server has recovered on its own.
