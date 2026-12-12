# Listing waba.cloud in MCP directories

How to get the hosted MCP server (`https://waba.cloud/mcp`) listed where agent builders look for MCP servers. Nothing here has been published yet. Every step below is for a person with the right access to run.

Researched on 2026-12-07. Directories change often, so re-check a step if it fails.

## Summary

| Directory | Method | Account needed | Picked up from the official registry |
|---|---|---|---|
| [Official MCP Registry](https://registry.modelcontextprotocol.io) | `mcp-publisher` CLI, DNS TXT proof for `waba.cloud` | No (a domain key, not an account) | n/a (this is the registry) |
| [Glama](https://glama.ai/mcp/connectors) | Automatic: registry remotes become connectors at `glama.ai/mcp/connectors/<registry name>`. The repo is already listed at [glama.ai/mcp/servers/periskope-org/waba](https://glama.ai/mcp/servers/periskope-org/waba) | Only to claim ownership (GitHub sign-in) | Yes |
| [PulseMCP](https://www.pulsemcp.com/submit) | Submissions are paused. PulseMCP says it will pick up registry servers automatically when it reopens | No | Yes (stated by PulseMCP) |
| [Smithery](https://smithery.ai) (now part of Arcade) | Self-serve publishing is gone (`/new` and the publish docs return 404). The directory now holds a curated set of verified servers. Ask by email (see below) | No | Not documented |
| [mcp.so](https://mcp.so/submit) | Web form, type "Remote Server". Free (reviewed) or $39 (published right away) | Probably (sign-in, submissions live in a user dashboard) | Not documented |
| [punkpeye/awesome-mcp-servers](https://github.com/punkpeye/awesome-mcp-servers) | PR adding one line to the README (self-hostable repo) | GitHub account | No |
| [punkpeye/awesome-remote-mcp-servers](https://github.com/punkpeye/awesome-remote-mcp-servers) | PR adding one 3-line entry (hosted endpoint). The maintainer's guide sends remote-only servers here | GitHub account, and it must star the repo | No (but needs the Glama connector, which comes from the registry) |
| [wong2/awesome-mcp-servers](https://github.com/wong2/awesome-mcp-servers) | No PRs. Submit at [mcpservers.org/submit](https://mcpservers.org/submit) | No (the form asks for a contact email) | No (the form has an optional registry-name field) |
| [appcypher/awesome-mcp-servers](https://github.com/appcypher/awesome-mcp-servers) | None. The repo was archived (read-only) in 2026 | n/a | n/a |

## Status (2026-12-12)

- **Official MCP Registry:** live as `cloud.waba/whatsapp`.
- **Glama:** connector live, and linked from the README and /docs.
- **mcpservers.org:** approved and live (2026-12-12).
- **punkpeye/awesome-mcp-servers:** PR #22438 open, waiting on the maintainer. The website backlink is in the PR description.
- **punkpeye/awesome-remote-mcp-servers:** PR #7827 open, waiting on the maintainer.
- **mcp.so:** skipped. It is now paid-only ($69); BK, 2026-12-11.
- **Smithery:** the email is not sent yet.

Suggested order: 1) official registry, 2) wait for the Glama connector to appear, 3) add the Glama links (prerequisites below), 4) the two punkpeye PRs, mcpservers.org and mcp.so, 5) the Smithery email.

## 1. Official MCP Registry

### Namespace: `cloud.waba/whatsapp`

Use the domain namespace `cloud.waba/*` (reverse DNS of `waba.cloud`), not `io.github.periskope-org/waba`:

- **The name matches the endpoint.** The registry checks only the namespace, not the remote URL. Its docs recommend DNS or HTTP auth when the URL is on your own domain, so users can see the name and the URL belong to the same publisher. With `io.github.periskope-org/...`, anyone reading the listing has to trust that the org runs `waba.cloud`.
- **GitHub org publishing is awkward today.** `mcp-publisher login github` (the device flow) cannot publish to org namespaces (registry issue #1468). It needs an org **Owner** using a PAT with `read:org`, or GitHub Actions OIDC.
- **It isn't tied to one person.** Anyone holding the domain key can publish, whatever their GitHub role.
- **Downstream IDs use the name.** Glama connector URLs use the registry name (`glama.ai/mcp/connectors/cloud.waba/whatsapp`), and the awesome-remote list badge uses it too.

The server part is `whatsapp`, so a registry search for "whatsapp" matches the name. It is also the key the plugin uses in `plugin/mcp.json`.

### DNS or HTTP proof

**We use HTTP proof** (2026-12-07): the zone is on Cloudflare, which the operator can't change, so the website serves the public key at `https://waba.cloud/.well-known/mcp-registry-auth` (`apps/web/app/.well-known/mcp-registry-auth/route.ts`). The private key is in Secret Manager as `mcp-registry-key` (hex). Publish with `mcp-publisher login http --domain waba.cloud --private-key $(gcloud secrets versions access latest --secret mcp-registry-key --project waba-cloud-prod)`, then `mcp-publisher publish`. The DNS steps below are kept for reference.

### `server.json`

`server.json` is at the repo root. It is a remote-only entry, with `remotes[0]` = `streamable-http` `https://waba.cloud/mcp` and no `packages`. It also has `title`, `websiteUrl` (`/docs`), `repository` (with the GitHub repo id) and the bright green 512px icon. It sets no `headers`. Clients find OAuth through `/.well-known/oauth-protected-resource/mcp` (the server answers 401 with `WWW-Authenticate`). An API key also works as `Authorization: Bearer <key>`, but declaring a required header would make clients ask for a key instead of using OAuth.

It validates against the published schema `https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json` (checked with ajv). Run `mcp-publisher validate` before publishing as well.

Each publish needs a **new `version`**, because published versions are immutable. Bump `version` in `server.json` for each re-publish (for example when the description changes).

### Steps (one-time key, then publish)

Run these from the repo root on a trusted machine. **Never commit `key.pem` or the hex key.** Keep them in the team password manager.

```bash
# 0. Install the CLI (macOS)
brew install mcp-publisher openssl@3
OPENSSL=/opt/homebrew/opt/openssl@3/bin/openssl   # macOS LibreSSL can't do Ed25519

# 1. Make an Ed25519 key pair (keep key.pem out of the repo)
$OPENSSL genpkey -algorithm Ed25519 -out ~/waba-mcp-registry-key.pem
PUBLIC_KEY="$($OPENSSL pkey -in ~/waba-mcp-registry-key.pem -pubout -outform DER | tail -c 32 | base64)"
echo "v=MCPv1; k=ed25519; p=${PUBLIC_KEY}"
```

2. In Cloudflare DNS for `waba.cloud`, add a TXT record at the **apex** (not `_mcp-auth`):

| Type | Name | Content | TTL |
|---|---|---|---|
| TXT | `@` (`waba.cloud`) | `v=MCPv1; k=ed25519; p=<PUBLIC_KEY from step 1>` | Auto |

```bash
# 3. Check it has propagated
dig TXT waba.cloud +short      # expect "v=MCPv1; k=ed25519; p=..."

# 4. Log in with the domain key (the key goes through an env var, not argv)
MCP_PRIVATE_KEY="$($OPENSSL pkey -in ~/waba-mcp-registry-key.pem -noout -text | sed -n '/priv:/,/pub:/p' | sed '1d;$d' | tr -d ' :\n')" \
  mcp-publisher login dns --domain waba.cloud

# 5. Validate and publish
mcp-publisher validate server.json
mcp-publisher publish server.json

# 6. Check it is live
curl -s "https://registry.modelcontextprotocol.io/v0.1/servers?search=cloud.waba/whatsapp"
mcp-publisher status    # optional
```

Leave the TXT record in place for future publishes. To rotate the key: add the new record, log in with the new key, then delete the old record.

Optional CI later: store the hex key as a repo secret (`MCP_PRIVATE_KEY`) and run `mcp-publisher login dns --domain waba.cloud` and `mcp-publisher publish` in a workflow when `server.json` changes.

### HTTP proof (alternative, not recommended)

If DNS isn't possible, use the same key pair, then:

- Serve `GET https://waba.cloud/.well-known/mcp-registry-auth` with status `200`, `Content-Type: text/plain`, no redirects, and this exact body (one line):

  ```
  v=MCPv1; k=ed25519; p=<PUBLIC_KEY from step 1>
  ```

  The public key is not a secret, so it may be committed. The private key must not be. Only the OAuth `.well-known` paths go to the API server; other `waba.cloud/.well-known/*` paths are served by the Next.js site, which is where this route lives. The registry fetches from Google Cloud with `User-Agent: mcp-registry/1.0` and a 15 s budget, so no WAF or bot rules may challenge it.
- Then log in with `mcp-publisher login http --domain waba.cloud` (same `MCP_PRIVATE_KEY` as step 4) and publish as above.

## 2. Glama

- **Method:** automatic. Glama turns registry remote servers into connectors at `https://glama.ai/mcp/connectors/<registry name>`. Checked: connectors for servers published in the last two weeks exist, and an unknown name returns 404. After publishing, `https://glama.ai/mcp/connectors/cloud.waba/whatsapp` should appear. The GitHub repo is already listed at `https://glama.ai/mcp/servers/periskope-org/waba`.
- **Account:** only to claim ownership (GitHub sign-in on glama.ai, then claim the connector and the server so they show "Ownership verified").
- **Entry text:** none to submit.

## 3. PulseMCP

- **Method:** none for now. `pulsemcp.com/submit` says: "We are not accepting new MCP server or client submissions right now". It also says to publish to the official registry, "we will pick it up automatically once we are back".
- **Account:** no.
- **Entry text:** none. The registry listing is the submission.

## 4. Smithery (now part of Arcade)

- **Method:** Smithery became part of Arcade. Its proxy and accounts shut down on 2026-10-31, and smithery.ai is now "a public directory of MCP servers" with a "curated set of verified servers" showing direct MCP URLs. The old self-serve routes (`smithery.ai/new`, `smithery mcp publish <url>`, `/docs/build/publish`) now return 404. The only contact `smithery.ai/future` gives is Anirudh Kamath, `ani [at] smithery [dot] ai`.
- **Account:** no (email).
- **Message to send:**

  > Subject: Directory listing: waba.cloud (hosted WhatsApp Cloud API MCP server)
  >
  > Hi, please consider waba.cloud for the Smithery directory. It is a free, hosted remote MCP server for the WhatsApp Business Platform (Cloud API): connect numbers, lint and submit templates, send messages and broadcasts, and receive signed webhooks (77 tools).
  >
  > - MCP URL: https://waba.cloud/mcp (Streamable HTTP; OAuth 2.1 with dynamic client registration, or an API key as a Bearer token)
  > - Official MCP Registry: cloud.waba/whatsapp
  > - Docs: https://waba.cloud/docs (llms.txt: https://waba.cloud/llms.txt)
  > - Source (AGPL-3.0): https://github.com/periskope-org/waba

## 5. mcp.so

- **Method:** web form at `https://mcp.so/submit`, type **Remote Server**. The form asks for "Repository URL" (required) and "Name". Free submissions are reviewed. The $39 option publishes immediately with a badge. Free is enough.
- **Account:** probably. The header has Sign In and submissions show in a user dashboard. Not confirmed, since we didn't sign in.
- **Values:**
  - Type: `Remote Server`
  - Repository URL: `https://github.com/periskope-org/waba`
  - Name: `waba.cloud`
  - Description, if asked: `Free, hosted WhatsApp Cloud API for agents: connect numbers, lint and submit templates, send messages and broadcasts, and receive signed webhooks. MCP: https://waba.cloud/mcp (OAuth or API key).`

## 6. Awesome lists

### Prerequisites (punkpeye lists)

Both punkpeye lists only merge entries that show a **backlink to the Glama listing**:

- **awesome-mcp-servers:** a link or badge to `https://glama.ai/mcp/servers/periskope-org/waba` in our README or on our site, named in the PR description. Suggested README line:

  ```markdown
  [![periskope-org/waba MCP server](https://glama.ai/mcp/servers/periskope-org/waba/badges/score.svg)](https://glama.ai/mcp/servers/periskope-org/waba)
  ```

- **awesome-remote-mcp-servers:** a link from **our website** (a GitHub README doesn't count) to `https://glama.ai/mcp/connectors/cloud.waba/whatsapp`, for example on `waba.cloud/docs`. Put that page's URL in the PR description. The account opening the PR must also **star** the repo. The connector exists only after the registry publish (section 1).

### punkpeye/awesome-mcp-servers

- **Method:** fork, edit `README.md`, open a PR. Section **💬 Communication**, alphabetical (case-insensitive): after `paigy-ai/mcp`, before `PhilflowIO/dav-mcp`. Markers: 📇 TypeScript, ☁️ cloud service.
- **Account:** GitHub.
- **Diff:**

```diff
 - [paigy-ai/mcp](https://github.com/paigy-ai/mcp) ...
+- [periskope-org/waba](https://github.com/periskope-org/waba) [![periskope-org/waba MCP server](https://glama.ai/mcp/servers/periskope-org/waba/badges/score.svg)](https://glama.ai/mcp/servers/periskope-org/waba) 📇 ☁️ - WhatsApp Business Cloud API for agents: connect numbers, lint and submit templates, send messages and broadcasts, and get signed webhooks. Free hosted at `https://waba.cloud/mcp`, or self-host.
 - [PhilflowIO/dav-mcp](https://github.com/PhilflowIO/dav-mcp) ...
```

- **PR title:** `Add periskope-org/waba (WhatsApp Business Cloud API)`. PR description: one sentence and the backlink location.

### punkpeye/awesome-remote-mcp-servers

- **Method:** star the repo, fork, edit `README.md`, open a PR. Section **💬 Communication**, alphabetical by name: after `volai`, before `Widely`. CI checks that the endpoint answers (ours answers 401 with an OAuth `WWW-Authenticate` header, which CI labels as OAuth) and that the badge resolves.
- **Account:** GitHub (must star the repo).
- **Diff** (description is under 120 characters):

```diff
 - [volai](https://volai.cz/en) `https://volai.cz/mcp`
   ...
+- [waba.cloud](https://waba.cloud) `https://waba.cloud/mcp`
+  [![waba.cloud MCP connector](https://glama.ai/mcp/connectors/cloud.waba/whatsapp/badges/score.svg)](https://glama.ai/mcp/connectors/cloud.waba/whatsapp)
+  🔐 - Run WhatsApp Business from an agent: numbers, templates, messages, broadcasts and webhooks. Free and hosted.
 - [Widely](https://widely-mobile.com/mcp) `https://mcp.widely-mobile.com/mcp`
```

- **PR title:** `Add waba.cloud (WhatsApp Business Cloud API)`. PR description: what it does, plus the waba.cloud page URL that links to the Glama connector.

### wong2/awesome-mcp-servers (mcpservers.org)

- **Method:** the README says "We do not accept PRs. Please submit your MCP on the website: https://mcpservers.org/submit". Choose the **Free** plan (reviewed within about 2 weeks). Premium is $39.
- **Account:** no. The form asks for a contact email.
- **Values:**
  - Server Name: `waba.cloud`
  - Category: `Communication`
  - Short Description: `Free, hosted WhatsApp Cloud API for agents: connect numbers, lint and submit templates, send messages and broadcasts, and receive signed webhooks.`
  - Repository, Website or Documentation: `https://waba.cloud/docs`
  - Official MCP Registry Name: `cloud.waba/whatsapp`
  - Supports remote connections: checked
  - Contact Email: a team address

### appcypher/awesome-mcp-servers

Archived and read-only (last push 2026-05-06), so it accepts no PRs or issues. Skip it.

## Wording rules for every listing

- Say "free, hosted". Don't promise instant onboarding: onboarding new businesses waits on Meta App Review.
- Don't mention the WhatsApp Business app coexistence feature, and don't name customers.
- Facts to reuse: `https://waba.cloud/mcp` (Streamable HTTP, OAuth 2.1 with dynamic client registration, API keys as Bearer tokens), 77 tools, HTTP API `POST https://waba.cloud/v1/<tool>`, docs `https://waba.cloud/docs`, `https://waba.cloud/llms.txt`. Claude Code plugin: `claude plugin marketplace add periskope-org/waba`, then `claude plugin install waba@periskope`.
