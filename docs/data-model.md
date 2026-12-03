# Data model

How waba.cloud stores data: what each table is for, how things are named, how the schema changes, and how long data is kept. The source of truth is [`src/db/schema.ts`](../src/db/schema.ts). This page explains the rules behind it.

Storage is Postgres 17 (Cloud SQL in production). Dev and tests use PGlite, which is Postgres compiled to WebAssembly, so the same SQL and migrations run everywhere.

## Entities

```
users ──< workspace_members >── workspaces
                                   │
          ┌────────────┬───────────┼──────────────┬───────────────┐
   whatsapp_accounts  customers  api_keys,     webhook_endpoints  broadcasts
          │              │       oauth_tokens         │               │
     phone_numbers   customer_identities        webhook_deliveries  broadcast_recipients
          │          consents, suppressions
          └─── chats ───┘
                 │
              messages
```

| Concept | Table | Notes |
|---|---|---|
| Person who signs in | `users` | One row per email address, across workspaces. |
| Tenant | `workspaces` | Everything a customer owns hangs off a workspace. Limits, policy and retention are set per workspace. |
| Membership | `workspace_members` | Role is `owner`, `admin` or `member`. Each workspace has exactly one owner (partial unique index). |
| WhatsApp Business Account | `whatsapp_accounts` | A connection to a Meta WABA. Holds the sealed business token. Reconnecting the same WABA in the same workspace reuses the row. Connecting it from another workspace makes a new row, and history stays with the old one. |
| Business phone number | `phone_numbers` | Belongs to one `whatsapp_accounts` row. `status` (`connected`/`disconnected`) is ours; `meta_status` is Meta's. |
| Customer | `customers` | A person the business talks to, scoped to one workspace. The same human in two workspaces is two customers. |
| Customer's ids | `customer_identities` | `phone`, `bsuid` (business-scoped user id, `CC.xxxx`) or `parent_bsuid`. Each id belongs to one customer per workspace. When a webhook shows that two customers are the same person, they are merged: the newer one points at the older through `merged_into_id`, and its identities, chats, messages, consents and list entries move over. |
| Conversation | `chats` | One per (our phone number, customer). `last_inbound_at` drives the 24-hour service window. |
| Message | `messages` | In, out and echo (sent from the WhatsApp Business app). References the chat, the customer and our phone number row. `address` is the exact id the message went to or came from. |
| Marketing consent | `consents` | History: a new row each time consent is granted, with `withdrawn_at` set when it is withdrawn. |
| Do-not-contact list | `suppressions` | Per customer, at most one active entry (`lifted_at IS NULL`). A lifted entry stays as history. |
| Templates | `templates` | Cache of Meta's templates per `whatsapp_accounts` row. |
| Bulk sends | `broadcasts`, `broadcast_recipients` | Recipients are deduplicated by customer. |
| Outbound webhooks | `webhook_endpoints`, `webhook_deliveries`, `webhook_attempts` | |
| Event stream | `events` (+ `event_dedupe_keys`) | What agents poll and webhooks deliver. |
| Logs | `meta_webhooks`, `api_requests`, `audit_log` | Raw Meta payloads, API calls with bodies, and who did what. |
| Console assistant | `agent_threads`, `agent_messages` | One person's conversations in one workspace. Messages are append-only AI SDK model messages, stored exactly as the model returned them so they replay unchanged. |
| Service status | `status_components`, `status_days`, `incidents` | What waba.cloud/status shows: the latest probe per component, probe counts per day, and incidents an operator posts. Not tenant data. |

## Naming

- **Tables** are plural `snake_case`, for example `whatsapp_accounts` or `customer_identities`. In TypeScript the same names are camelCase.
- **Our ids** are text with a type prefix and are sortable by creation time: `cus_06h3fcz2…`. The layout is the prefix, then 6 bytes of milliseconds, then 10 random bytes, in Crockford base32. Every prefix is registered in `ID_PREFIXES` (`src/lib/ids.ts`), and a test fails if code uses an unregistered one. Ids are never reused, so a deleted row's id stays unambiguous in logs.
- **Foreign keys** are named `<thing>_id` and always point at our own ids: `workspace_id`, `customer_id`, `phone_number_id` (→ `phone_numbers.id`), `whatsapp_account_id`.
- **Meta's ids** are prefixed `meta_`: `meta_waba_id`, `meta_phone_number_id`, `meta_template_id`, `meta_business_id`. So are Meta-owned fields we copy, such as `meta_status` and `meta_quality_rating`. The one exception is `wamid`, which is unambiguous on its own.
- **The public API speaks Meta's ids.** Tools take and return `phone_number_id` and `waba_id` with Meta's values, because that's what agents see in WhatsApp Manager and webhooks. Customers appear as `customer_id`, plus `wa_id` (their phone once known, otherwise their user id).
- **Every tenant table has `workspace_id`.** Each query filters on it, and it is the first column of most indexes.
- **Timestamps** end in `_at` and are `timestamptz`, for example `created_at`, `updated_at`, `lifted_at` and `content_purged_at`. A nullable `_at` column doubles as a flag (null means it hasn't happened).
- **Actors** are stored in `*_by` columns as a label (`api_key:key_…`, `oauth:<client>`, `web:<email>`, `customer`, `system`), not as a foreign key. Audit history survives deleted keys and users.
- **Statuses** are `text` with a `CHECK` constraint, not Postgres enums. Adding a value is a one-line migration, and the allowed values live next to the column in `schema.ts`.
- **jsonb** is used only for raw Meta data (`raw`, `payload`, `pricing`) and small typed settings (`policy`, `restrictions`, `setup`). Anything we filter or join on gets a real column.
- **Indexes and constraints** are named `<table>_<columns>_<idx|key|check>`.

## Log tables are partitioned by month

`meta_webhooks`, `events`, `webhook_deliveries`, `webhook_attempts`, `api_requests` and `audit_log` grow without limit and are only read recently. Each is range-partitioned by month on its time column (`<table>_YYYY_MM`). Because of that:

- Their primary keys include the time column, for example `(id, created_at)`, and they have no foreign keys to or from them.
- `waba_ensure_partitions(months_ahead, ref)` (in the baseline migration) creates the previous month through two months ahead. The retention job calls it every hour.
- Old data goes by dropping whole months, which is instant and leaves no bloat.
- Event deduplication can't be a unique index across partitions, so it uses the small `event_dedupe_keys` table, kept for 7 days.

## Retention

| Data | Kept | How |
|---|---|---|
| Message content (`messages.payload`) | `workspaces.message_retention_days`, default 90 (1–395) | Set to null, and `content_purged_at` recorded |
| Message rows (status, timestamps, pricing) | 395 days | Deleted in batches |
| `events`, `webhook_deliveries`, `webhook_attempts`, `meta_webhooks`, `api_requests` | 30 days | Monthly partition dropped once all of it is past retention |
| `api_requests` request/response bodies | 7 days | Set to null |
| `audit_log` | 2 years | Monthly partition dropped |
| `event_dedupe_keys` | 7 days | Deleted |
| Console assistant conversations (`agent_threads`, `agent_messages`) | 30 days after the last message | Deleted (messages cascade). `contact_erase` doesn't reach them. |
| `status_days` | 120 days (the page shows 90) | Deleted |
| Login codes, OAuth requests and codes | 1 day after expiry | Deleted |
| Sessions | 30 days after expiry or sign-out | Deleted |
| Customers, identities, consents, suppressions | While the workspace exists | Erasure (`contact_erase`) clears content and profile but keeps the ids, so the do-not-contact entry keeps working |

All of this runs in `src/core/retention.ts`, hourly, on the events service. Policy changes go in that file and in this table.

## Migrations

Migrations are SQL files in [`drizzle/`](../drizzle), generated by drizzle-kit from `schema.ts` and applied in order. Applied migrations are recorded in `drizzle.__drizzle_migrations`.

**Making a change:**

1. Edit `src/db/schema.ts`.
2. `npm run db:generate -- --name <verb_object>`, for example `add_chat_labels` or `drop_contacts_legacy`. Files are numbered `NNNN_verb_object.sql`.
3. Read the generated SQL. Hand-edit it only for what drizzle can't express (partitioning, functions, data backfills), and keep `schema.ts` in step so `db:generate` produces nothing afterwards.
4. Commit `drizzle/` with the code.

**CI checks** that `db:generate` produces no new migration (schema and migrations agree), that migrations apply to an empty Postgres 17 and re-run as a no-op, and that file names match the journal.

**Deploys** run migrations before any code rolls out. The `waba-migrate` Cloud Run job runs `node dist/db/migrate.js` with the new image, and the services update only if it succeeds. In production, servers don't migrate on boot (`MIGRATE_ON_BOOT` defaults to off there), and they refuse to start if the database is behind. Dev and tests migrate on boot.

**Every migration must work with the code already running,** because for a few minutes the old code runs against the new schema:

- Add columns as nullable or with a default, and add tables freely.
- To rename or remove something, release in steps: add the new thing, deploy code that writes both and reads the new one, backfill, deploy code that stops using the old one, and only then drop it in a later migration.
- Create indexes on large tables with `CREATE INDEX CONCURRENTLY` in a migration of its own.

**Never edit a migration that has shipped.** The history before launch was squashed into `0000_baseline.sql`. From here on, migrations are append-only.

## Erasure and deletion

- `contact_erase` clears message content, event data, logged request bodies and raw Meta webhooks that mention the person. It also deletes their consents and profile. The customer row and its ids stay, with an `erased` entry on the do-not-contact list (scope `all`), so they can't be messaged again by mistake.
- Copies already delivered to a customer's webhook endpoint, and chats on the phone or at Meta, are outside our reach. The tool says so.
