---
title: OAuth sign-in works with clients that check the issuer strictly
date: 2026-12-15
type: fixed
---

waba.cloud's OAuth metadata gave its issuer as `https://waba.cloud/`, with a trailing slash, while the protected resource metadata and the sign-in redirect used `https://waba.cloud`. Clients that compare these as exact strings, as the OAuth standards ask, could refuse to sign in.

All three now use the same address, without the slash. The same fix applies to `https://mcp.waba.cloud`, which names itself as the issuer.

**How to use it:** nothing to change in your setup. If an MCP client failed to sign in to waba.cloud before December 15, try connecting again.
