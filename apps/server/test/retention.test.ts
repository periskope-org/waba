import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { eq, sql } from "drizzle-orm";
import { makeCtx, makeWorkspace, seedNumber } from "./helpers.js";
import type { Actor } from "../src/context.js";
import { schema } from "../src/db/client.js";
import { emitEvent } from "../src/core/events.js";
import { chatFor, resolveCustomer } from "../src/core/customers.js";
import { maintainPartitions, runRetention, MESSAGE_ROW_DAYS } from "../src/core/retention.js";
import { newId } from "../src/lib/ids.js";

let t: Awaited<ReturnType<typeof makeCtx>>;
let actor: Actor;
let pn: string;
beforeEach(async () => {
  t = await makeCtx();
  actor = await makeWorkspace(t.ctx);
  pn = (await seedNumber(t.ctx, actor.workspaceId)).pnRowId;
});
afterEach(async () => t.close());

const DAY = 86400_000;
const partitions = async (table: string) => {
  const res = await t.ctx.db.execute<{ name: string }>(
    sql`select c.relname as name from pg_inherits i join pg_class c on c.oid = i.inhrelid join pg_class p on p.oid = i.inhparent where p.relname = ${table} order by 1`,
  );
  return ((res as { rows?: { name: string }[] }).rows ?? []).map((r) => r.name);
};
const month = (d: Date) => `${d.getUTCFullYear()}_${String(d.getUTCMonth() + 1).padStart(2, "0")}`;

async function message(ageDays: number) {
  const c = await resolveCustomer(t.ctx, actor.workspaceId, { phone: "14155550123" });
  const chat = await chatFor(t.ctx, actor.workspaceId, pn, c.id);
  const id = newId("msg");
  await t.ctx.db.insert(schema.messages).values({
    id,
    workspaceId: actor.workspaceId,
    phoneNumberId: pn,
    chatId: chat.id,
    customerId: c.id,
    address: "14155550123",
    direction: "in",
    type: "text",
    payload: { text: { body: "my address is 1 Main St" } },
    status: "received",
    createdAt: new Date(t.ctx.now().getTime() - ageDays * DAY),
  });
  return id;
}

describe("partitions", () => {
  it("creates months ahead and drops months past each table's retention", async () => {
    const now = t.ctx.now();
    const cur = month(now);
    expect(await partitions("events")).toContain(`events_${cur}`);

    // Three months on: the first months of events (30 days) go, audit_log (2 years) keeps them.
    t.advance(95 * DAY);
    const dropped = await maintainPartitions(t.ctx);
    expect(dropped).toContain(`events_${cur}`);
    expect(dropped.some((d) => d.startsWith("audit_log_"))).toBe(false);
    const ev = await partitions("events");
    expect(ev).not.toContain(`events_${cur}`);
    expect(ev).toContain(`events_${month(t.ctx.now())}`);
    // Writes at the new time land in a partition that now exists.
    await emitEvent(t.ctx, { workspaceId: actor.workspaceId, type: "webhook.test", data: {} });
  });

  it("routes rows to the month they belong to", async () => {
    await emitEvent(t.ctx, { workspaceId: actor.workspaceId, type: "webhook.test", data: { x: 1 } });
    const res = await t.ctx.db.execute<{ p: string }>(sql`select tableoid::regclass::text as p from events`);
    expect(((res as { rows?: { p: string }[] }).rows ?? [])[0]!.p).toBe(`events_${month(t.ctx.now())}`);
  });
});

describe("retention", () => {
  it("removes message content after the workspace's retention, keeps the row, and deletes rows after ~13 months", async () => {
    const fresh = await message(10);
    const old = await message(100);
    const ancient = await message(MESSAGE_ROW_DAYS + 5);
    const r = await runRetention(t.ctx);
    expect(r.message_contents_removed).toBe(1);
    expect(r.messages_deleted).toBe(1);
    const get = async (id: string) => (await t.ctx.db.select().from(schema.messages).where(eq(schema.messages.id, id)))[0];
    expect((await get(fresh))!.payload).not.toBeNull();
    const o = (await get(old))!;
    expect(o.payload).toBeNull();
    expect(o.contentPurgedAt).not.toBeNull();
    expect(o.status).toBe("received");
    expect(await get(ancient)).toBeUndefined();
    // Idempotent.
    expect((await runRetention(t.ctx)).message_contents_removed).toBe(0);
  });

  it("honours a shorter per-workspace retention", async () => {
    await t.ctx.db.update(schema.workspaces).set({ messageRetentionDays: 7 }).where(eq(schema.workspaces.id, actor.workspaceId));
    const id = await message(10);
    await runRetention(t.ctx);
    expect((await t.ctx.db.select().from(schema.messages).where(eq(schema.messages.id, id)))[0]!.payload).toBeNull();
  });

  it("forgets event dedupe keys after a week, so the table stays small", async () => {
    await emitEvent(t.ctx, { workspaceId: actor.workspaceId, type: "webhook.test", data: {}, dedupeKey: "k1" });
    expect(await emitEvent(t.ctx, { workspaceId: actor.workspaceId, type: "webhook.test", data: {}, dedupeKey: "k1" })).toBeNull();
    t.advance(8 * DAY);
    const r = await runRetention(t.ctx);
    expect(r.dedupe_keys_deleted).toBe(1);
  });
});
