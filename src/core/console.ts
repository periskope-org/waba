/** Read models for the web console. Everything is scoped to one account. */
import { and, count, desc, eq, gt, inArray, isNull, lt, max, sql } from "drizzle-orm";
import type { Ctx } from "../context.js";
import { schema } from "../db/client.js";
import { audit } from "./accounts.js";

const { phoneNumbers, wabas, messages, webhookEndpoints, webhookDeliveries, oauthTokens, oauthClients, apiKeys, events } = schema;
const DAY = 86400_000;

export async function numbersOverview(ctx: Ctx, accountId: string) {
  const rows = await ctx.db.select().from(phoneNumbers).where(eq(phoneNumbers.accountId, accountId)).orderBy(desc(phoneNumbers.createdAt));
  const ws = await ctx.db.select().from(wabas).where(eq(wabas.accountId, accountId));
  const since = new Date(ctx.now().getTime() - DAY);
  const stats = await ctx.db
    .select({
      pn: messages.phoneNumberId,
      out: sql<number>`count(*) filter (where ${messages.direction} <> 'in')::int`,
      inn: sql<number>`count(*) filter (where ${messages.direction} = 'in')::int`,
      failed: sql<number>`count(*) filter (where ${messages.status} = 'failed')::int`,
      last: max(messages.createdAt),
    })
    .from(messages)
    .where(and(eq(messages.accountId, accountId), gt(messages.createdAt, since)))
    .groupBy(messages.phoneNumberId);
  return rows.map((p) => {
    const s = stats.find((x) => x.pn === p.phoneNumberId);
    const w = ws.find((x) => x.id === p.wabaRef);
    return { ...p, waba: w, sent24h: s?.out ?? 0, received24h: s?.inn ?? 0, failed24h: s?.failed ?? 0, lastMessageAt: s?.last ?? null };
  });
}

export async function webhookHealth(ctx: Ctx, accountId: string) {
  const eps = await ctx.db
    .select()
    .from(webhookEndpoints)
    .where(and(eq(webhookEndpoints.accountId, accountId), isNull(webhookEndpoints.deletedAt)))
    .orderBy(desc(webhookEndpoints.createdAt));
  return eps;
}

export async function messagesPage(
  ctx: Ctx,
  accountId: string,
  q: { phoneNumberId?: string; direction?: string; status?: string; waId?: string; before?: string; limit?: number },
) {
  const conds = [eq(messages.accountId, accountId)];
  if (q.phoneNumberId) conds.push(eq(messages.phoneNumberId, q.phoneNumberId));
  if (q.direction === "in" || q.direction === "out" || q.direction === "echo") conds.push(eq(messages.direction, q.direction));
  if (q.status) conds.push(eq(messages.status, q.status));
  if (q.waId) conds.push(eq(messages.waId, q.waId.replace(/[^\d]/g, "")));
  if (q.before && !Number.isNaN(Date.parse(q.before))) conds.push(lt(messages.createdAt, new Date(q.before)));
  return ctx.db.select().from(messages).where(and(...conds)).orderBy(desc(messages.createdAt)).limit(Math.min(q.limit ?? 50, 200));
}

export async function messageById(ctx: Ctx, accountId: string, id: string) {
  return ctx.db.query.messages.findFirst({ where: and(eq(messages.accountId, accountId), eq(messages.id, id)) });
}

export async function deliveriesPage(ctx: Ctx, accountId: string, q: { endpointId?: string; status?: string; before?: string; limit?: number }) {
  const conds = [eq(webhookDeliveries.accountId, accountId)];
  if (q.endpointId) conds.push(eq(webhookDeliveries.endpointId, q.endpointId));
  if (q.status === "pending" || q.status === "succeeded" || q.status === "failed" || q.status === "cancelled") conds.push(eq(webhookDeliveries.status, q.status));
  if (q.before && !Number.isNaN(Date.parse(q.before))) conds.push(lt(webhookDeliveries.createdAt, new Date(q.before)));
  return ctx.db
    .select({ d: webhookDeliveries, eventId: events.id, eventType: events.type, url: webhookEndpoints.url })
    .from(webhookDeliveries)
    .innerJoin(events, eq(events.seq, webhookDeliveries.eventSeq))
    .innerJoin(webhookEndpoints, eq(webhookEndpoints.id, webhookDeliveries.endpointId))
    .where(and(...conds))
    .orderBy(desc(webhookDeliveries.createdAt))
    .limit(Math.min(q.limit ?? 50, 200));
}

export async function deliveryDetail(ctx: Ctx, accountId: string, id: string) {
  const [row] = await ctx.db
    .select({ d: webhookDeliveries, e: events, url: webhookEndpoints.url })
    .from(webhookDeliveries)
    .innerJoin(events, eq(events.seq, webhookDeliveries.eventSeq))
    .innerJoin(webhookEndpoints, eq(webhookEndpoints.id, webhookDeliveries.endpointId))
    .where(and(eq(webhookDeliveries.accountId, accountId), eq(webhookDeliveries.id, id)));
  if (!row) return null;
  const attempts = await ctx.db
    .select()
    .from(schema.webhookAttempts)
    .where(eq(schema.webhookAttempts.deliveryId, id))
    .orderBy(desc(schema.webhookAttempts.attemptedAt));
  return { ...row, attempts };
}

/** AI apps connected over OAuth: one row per client with a live refresh or access token. */
export async function connectedApps(ctx: Ctx, accountId: string) {
  const rows = await ctx.db
    .select({ clientId: oauthTokens.clientId, scopes: sql<string[]>`max(${oauthTokens.scopes}::text)`, last: max(oauthTokens.createdAt), n: count() })
    .from(oauthTokens)
    .where(and(eq(oauthTokens.accountId, accountId), isNull(oauthTokens.revokedAt), gt(oauthTokens.expiresAt, ctx.now())))
    .groupBy(oauthTokens.clientId);
  if (!rows.length) return [];
  const clients = await ctx.db.select().from(oauthClients).where(inArray(oauthClients.clientId, rows.map((r) => r.clientId)));
  return rows.map((r) => {
    const info = clients.find((c) => c.clientId === r.clientId)?.info as { client_name?: string; client_uri?: string; redirect_uris?: string[] } | undefined;
    let name = info?.client_name;
    if (!name) {
      try {
        name = new URL(info?.redirect_uris?.[0] ?? r.clientId).host;
      } catch {
        name = r.clientId;
      }
    }
    const scopes = String(r.scopes ?? "").replace(/[{}"]/g, "").split(",").filter(Boolean);
    return { clientId: r.clientId, name, scopes, lastAuthorizedAt: r.last };
  });
}

export async function revokeApp(ctx: Ctx, accountId: string, clientId: string, by: string) {
  await ctx.db
    .update(oauthTokens)
    .set({ revokedAt: ctx.now() })
    .where(and(eq(oauthTokens.accountId, accountId), eq(oauthTokens.clientId, clientId), isNull(oauthTokens.revokedAt)));
  await audit(ctx, accountId, by, "oauth.revoked", clientId);
}

/** Human labels for credential ids in logs: API key names and OAuth app names. */
export async function credentialLabels(ctx: Ctx, accountId: string) {
  const keys = await ctx.db.select({ id: apiKeys.id, name: apiKeys.name }).from(apiKeys).where(eq(apiKeys.accountId, accountId));
  const apps = await ctx.db
    .select({ clientId: oauthTokens.clientId })
    .from(oauthTokens)
    .where(eq(oauthTokens.accountId, accountId))
    .groupBy(oauthTokens.clientId);
  const clients = apps.length ? await ctx.db.select().from(oauthClients).where(inArray(oauthClients.clientId, apps.map((a) => a.clientId))) : [];
  const map = new Map<string, string>();
  for (const k of keys) map.set(k.id, `Key “${k.name}”`);
  for (const c of clients) map.set(c.clientId, ((c.info as { client_name?: string }).client_name ?? "OAuth app").slice(0, 60));
  return map;
}
