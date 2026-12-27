# Operating the hosted service

The hosted service onboards businesses under our Tech Provider app, so abuse by one account hurts every account. These are the controls, and how to use them.

## Hosts

- `https://waba.cloud`: the website and console, and the canonical MCP server (`/mcp`), HTTP API (`/v1/<tool>`) and OAuth. The load balancer sends those paths to `waba-api` (`site_api_paths` in `infra/lb.tf`); the server advertises this host because `PUBLIC_API_URL` is set to it.
- `https://mcp.waba.cloud` (`PUBLIC_URL`): everything goes to `waba-api`. It serves the same MCP server, OAuth and API as an alias, forever: existing connectors, OAuth clients and API scripts use it. Meta's webhook callback (`/webhooks/meta`) and the Embedded Signup pages (`/onboard/<token>`) stay here, as registered in the Meta app; `/admin` and `/healthz` are only here.

OAuth discovery follows the host a client connects to: each host is its own issuer and resource, and tokens issued on either work on both.

## What runs automatically

| Control | Default | What the agent sees |
|---|---|---|
| Messages per minute, per account | 60 | `rate_limited` with `retry_after_seconds` |
| New conversations per rolling 24h (unique people sent a template outside the 24h window) | 250 | `daily_limit_reached` |
| The same, once Meta trusts the account (a number at `TIER_1K` or above, no RED quality) | 2000 | `daily_limit_reached` |
| Templates created per 24h | 20 | `daily_limit_reached` |
| Signup and login codes per IP per hour | 10 | `rate_limited` |
| Signup and login codes per email address | 5 per 15 minutes, 20 per rolling 24h | `rate_limited` |
| Team invite emails | 1 per address per 10 minutes, 50 per workspace per 24h | `rate_limited` |
| Emailed console sign-in links | 3 per address per 15 minutes, 50 per workspace per 24h | `rate_limited` |
| Disposable email domains | blocked for new accounts | `email_not_allowed` |

Replies inside the 24h window are never capped by the daily limit, and repeat messages to someone already contacted today don't count again.

**Automatic restrictions**, checked after failed deliveries, opt-outs and template rejections (once an account has messaged 50+ new people in 24h):

| Signal (last 24h) | Threshold | Restriction |
|---|---|---|
| Recipients failing with Meta 131049, 131050 or 131026 | over 25% | Marketing, 24h |
| Recipients replying STOP | over 5% | Marketing, 24h |
| Templates rejected by Meta | 5 or more | Creating templates, 24h |
| Automatic restrictions in 7 days | 3 | All sending, until an operator clears it |

Each restriction emits an `workspace.restricted` event to the customer, shows in `workspace_get`, and emails `OPERATOR_EMAIL`.

## Admin API

Set `ADMIN_TOKEN` (at least 32 characters) to enable it. Every call needs `Authorization: Bearer $ADMIN_TOKEN`; actions are written to the account's audit log.

```bash
A="Authorization: Bearer $ADMIN_TOKEN"; H="content-type: application/json"; U=https://mcp.waba.cloud/admin   # /admin is only on the API host, not waba.cloud

curl -H "$A" $U/health                                   # accounts that need attention, low-quality numbers, flags
curl -H "$A" "$U/accounts?q=acme"                        # find an account
curl -H "$A" $U/accounts/acct_123                        # limits, usage, restrictions, numbers, recent audit log

# Per account
curl -H "$A" -H "$H" -d '{"scope":"marketing","reason":"Spam reports","hours":48}' $U/accounts/acct_123/restrict
curl -H "$A" -H "$H" -d '{"scope":"sending"}' $U/accounts/acct_123/clear
curl -H "$A" -H "$H" -d '{"reason":"Abuse"}' $U/accounts/acct_123/suspend   # all credentials stop working
curl -H "$A" -X POST $U/accounts/acct_123/unsuspend
curl -H "$A" -H "$H" -X PATCH -d '{"new_conversations_per_day":5000,"trusted":true}' $U/accounts/acct_123/policy   # null removes an override

# Service-wide kill switches
curl -H "$A" -H "$H" -d '{"sending_disabled":true}' $U/flags      # also signups_disabled, onboarding_disabled
curl -H "$A" $U/flags

# Invites (SIGNUP_MODE=invite)
curl -H "$A" -H "$H" -d '{"count":10,"note":"launch batch","days":30}' $U/invites
```

Restriction scopes: `sending` (all outbound), `marketing` (marketing templates), `templates` (creating templates). Omit `hours` to restrict until cleared.

## Launch checklist

1. `SIGNUP_MODE=invite`, `ADMIN_TOKEN` and `OPERATOR_EMAIL` set.
2. Hand out invites in small batches and watch `/admin/health` daily.
3. Open signups (`SIGNUP_MODE=open`) once the automatic restrictions have been quiet for a few weeks.
