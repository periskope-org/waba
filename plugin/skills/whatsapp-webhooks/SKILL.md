---
name: whatsapp-webhooks
description: Receive WhatsApp events (inbound messages, delivery statuses, template reviews, quality alerts) by webhook or polling — set up endpoints, verify signatures, debug failed deliveries, replay missed events. Use when the user wants to receive or forward WhatsApp messages/events to their system, or a webhook isn't arriving.
---

# Receiving events

Every event is stored. You can **poll** it (`events_poll`) or have it **pushed** (`webhook_create`). Both read the same stream.

## Polling (no server needed)
Call `events_poll` with `after: <last next_cursor>`. Persist `next_cursor` after each call. Filter with `types`, e.g. `["message.received"]` or `["message.*"]`.

## Webhooks
1. `webhook_event_types` lists the event catalog.
2. `webhook_create` takes `url` (https), optional `event_types` and `phone_number_ids`. Save `secret` (`whsec_…`) immediately; it is shown once.
3. `webhook_test` sends a test event and returns the receiver's HTTP status.

### Verify signatures (Standard Webhooks)
Headers: `webhook-id`, `webhook-timestamp`, `webhook-signature` (space-separated `v1,<base64>`; there are two during secret rotation).

```ts
import { createHmac, timingSafeEqual } from "node:crypto";
export function verify(secret: string, h: Headers, rawBody: string) {
  const key = Buffer.from(secret.split("_")[1], "base64");
  const id = h.get("webhook-id")!, ts = h.get("webhook-timestamp")!;
  if (Math.abs(Date.now() / 1000 - Number(ts)) > 300) return false;
  const expected = createHmac("sha256", key).update(`${id}.${ts}.${rawBody}`).digest();
  return h.get("webhook-signature")!.split(" ").some((s) => {
    const sig = Buffer.from(s.split(",")[1] ?? "", "base64");
    return sig.length === expected.length && timingSafeEqual(sig, expected);
  });
}
```
```python
import base64, hmac, hashlib, time
def verify(secret, headers, raw_body: bytes):
    key = base64.b64decode(secret.split("_", 1)[1])
    mid, ts = headers["webhook-id"], headers["webhook-timestamp"]
    if abs(time.time() - int(ts)) > 300: return False
    expected = base64.b64encode(hmac.new(key, f"{mid}.{ts}.".encode() + raw_body, hashlib.sha256).digest()).decode()
    return any(hmac.compare_digest(s.split(",", 1)[1], expected) for s in headers["webhook-signature"].split(" "))
```
Libraries such as `standardwebhooks` (npm, pip) also work.

### Receiver rules
- Return 2xx within 10 seconds. Do heavy work asynchronously.
- Delivery is at least once and may arrive out of order. Dedupe on `webhook-id`; order by the payload's `cursor`.

## When deliveries fail
- `webhook_deliveries` with `status: "failed"` or `"pending"` shows `last_status_code` and `last_error`.
- `webhook_delivery_attempts` shows each attempt's response snippet and latency.
- Retries run for about 3 days (10s → 24h). An endpoint that keeps failing for 3 days is **disabled**. After fixing the receiver:
  1. `webhook_update` with `status: "active"`
  2. `webhook_replay`, which re-sends failed events from the last 3 days, or pass a `since`/`until` window or `event_ids`.
- Planned receiver maintenance: `webhook_update` with `status: "paused"` makes events queue without using up retries. Resume afterwards.
- Rotating the secret: `webhook_rotate_secret`. The old secret keeps signing for 24 hours, so deploy the new one in that window.
