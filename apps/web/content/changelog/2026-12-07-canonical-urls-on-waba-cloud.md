---
title: The MCP server and HTTP API now live at waba.cloud
date: 2026-12-07
type: changed
links:
  - title: Set up with your AI
    url: /setup
  - title: API reference
    url: /docs/api
---

`https://waba.cloud/mcp` is now the main address of the MCP server, and `https://waba.cloud/v1/<tool>` the main address of the HTTP API. The docs, `llms.txt`, the console and the plugin's default connector all use them.

- `https://mcp.waba.cloud` keeps working for MCP, OAuth and the API. You don't need to change anything.
- OAuth works on either host: a client finishes sign-in on the host it started on, and its tokens work on both. API keys work on both.
- Meta-facing addresses don't change.

**How to use it:** for a new connection, add `https://waba.cloud/mcp` as a custom connector, or run `claude mcp add --transport http waba https://waba.cloud/mcp`. From your own code, call `POST https://waba.cloud/v1/<tool>` with your API key.
