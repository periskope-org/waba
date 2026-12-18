-- The first coexistence number synced its history before #83, so its media, chat order and progress were wrong.
-- Run its history webhooks again (processing is idempotent; the events service picks up unprocessed ones each minute).
UPDATE "meta_webhooks" SET "processed_at" = NULL
WHERE "received_at" >= '2026-12-18 09:43:00+00' AND "received_at" < '2026-12-18 09:44:00+00'
  AND "body"->'entry'->0->'changes'->0->>'field' = 'history';--> statement-breakpoint
-- Synced incoming messages kept Meta's read marker as their status; live ones are 'received'.
UPDATE "messages" SET "status" = 'received' WHERE "direction" = 'in' AND "status" = 'pending';
