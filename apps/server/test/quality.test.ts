import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { makeCtx, makeWorkspace, seedNumber } from "./helpers.js";
import type { Actor } from "../src/context.js";
import { pollEvents } from "../src/core/events.js";
import * as quality from "../src/core/quality.js";
import * as compliance from "../src/core/compliance.js";
import { schema } from "../src/db/client.js";
import { newId } from "../src/lib/ids.js";
import { chatFor, resolveCustomer } from "../src/core/customers.js";

let t: Awaited<ReturnType<typeof makeCtx>>;
let actor: Actor;
let pn: string;
beforeEach(async () => {
  t = await makeCtx();
  actor = await makeWorkspace(t.ctx);
  pn = (await seedNumber(t.ctx, actor.workspaceId)).pnRowId;
});
afterEach(async () => t.close());

/** Seed outbound template messages with given outcomes, one customer and chat each. */
async function sent(n: number, o: { template?: string; status?: string; errorCode?: number; from?: number; minutesAgo?: number }) {
  const rows = [];
  for (let i = 0; i < n; i++) {
    const address = `1415555${String((o.from ?? 0) + i).padStart(4, "0")}`;
    const c = await resolveCustomer(t.ctx, actor.workspaceId, { phone: address });
    const chat = await chatFor(t.ctx, actor.workspaceId, pn, c.id);
    rows.push({
      id: newId("msg"),
      workspaceId: actor.workspaceId,
      phoneNumberId: pn,
      chatId: chat.id,
      customerId: c.id,
      address,
      direction: "out" as const,
      type: "template",
      payload: { template: { name: o.template ?? "promo", language: { code: "en_US" } } },
      status: o.status ?? "delivered",
      error: o.errorCode ? { errors: [{ code: o.errorCode }] } : null,
      createdAt: new Date(t.ctx.now().getTime() - (o.minutesAgo ?? 60) * 60_000),
    });
  }
  await t.ctx.db.insert(schema.messages).values(rows);
  return rows;
}

describe("quality", () => {
  it("reports per-template delivery, reads, replies and opt-outs", async () => {
    const a = await sent(10, { template: "promo", status: "read" });
    await sent(10, { template: "promo", status: "delivered", from: 10 });
    await sent(5, { template: "order_update", status: "failed", errorCode: 131026, from: 20 });
    // Two people replied within 24h, one opted out.
    await t.ctx.db.insert(schema.messages).values(
      a.slice(0, 2).map((m) => ({ id: newId("msg"), workspaceId: actor.workspaceId, phoneNumberId: pn, chatId: m.chatId, customerId: m.customerId, address: m.address, direction: "in" as const, type: "text", payload: {}, status: "received", createdAt: new Date(m.createdAt.getTime() + 60_000) })),
    );
    await compliance.addSuppressions(t.ctx, actor.workspaceId, "customer", { wa_ids: [a[3]!.address], scope: "marketing", reason: "opted_out", source: "STOP" });

    const r = await quality.qualityReport(t.ctx, actor.workspaceId, {});
    const promo = r.templates.find((x) => x.template === "promo")!;
    expect(promo).toMatchObject({ sent: 20, delivered: 20, read: 10, replied: 2, opted_out: 1 });
    expect(promo.rates.read).toBe(0.5);
    const ou = r.templates.find((x) => x.template === "order_update")!;
    expect(ou.failed).toBe(5);
    expect(r.numbers[0]!.totals!.sent).toBe(25);
    expect(r.numbers[0]!.daily.length).toBeGreaterThan(0);
  });

  it("warns early about opt-outs, dead numbers and Meta holding back marketing", async () => {
    const ok = await sent(40, { status: "delivered" });
    await sent(8, { status: "failed", errorCode: 131026, from: 100 });
    await sent(4, { status: "failed", errorCode: 131049, from: 200 });
    await sent(4, { status: "failed", errorCode: 131066, from: 300 });
    await compliance.addSuppressions(t.ctx, actor.workspaceId, "customer", { wa_ids: ok.slice(0, 2).map((m) => m.address), scope: "marketing", reason: "opted_out", source: "STOP" });
    const w = await quality.qualityWarnings(t.ctx, actor.workspaceId);
    const keys = w.map((x) => x.key);
    expect(keys).toEqual(expect.arrayContaining(["opt_outs:222", "undeliverable:222", "engagement_limited:222", "quality_withheld:222"]));
    for (const x of w) expect(x.what_to_do.length).toBeGreaterThan(20);
  });

  it("flags medium/low numbers and templates, and emits each warning once a day", async () => {
    await t.ctx.db.update(schema.phoneNumbers).set({ metaQualityRating: "YELLOW" }).where(eq(schema.phoneNumbers.metaPhoneNumberId, "222"));
    await t.ctx.db.insert(schema.templates).values({ id: "t1", workspaceId: actor.workspaceId, whatsappAccountId: (await t.ctx.db.select().from(schema.whatsappAccounts))[0]!.id, metaTemplateId: "999", name: "promo", language: "en_US", category: "MARKETING", metaStatus: "APPROVED", metaQualityScore: "RED" });
    const w = await quality.qualityWarnings(t.ctx, actor.workspaceId);
    expect(w.map((x) => x.key)).toEqual(["rating_yellow:222", "template_quality:promo:en_US"]);

    await quality.scanQuality(t.ctx);
    await quality.scanQuality(t.ctx);
    const evs = (await pollEvents(t.ctx, actor.workspaceId, { types: ["quality.warning"] })).events;
    expect(evs).toHaveLength(2);
    t.advance(25 * 3600_000);
    await quality.scanQuality(t.ctx);
    expect((await pollEvents(t.ctx, actor.workspaceId, { types: ["quality.warning"] })).events).toHaveLength(4);
  });

  it("stays quiet on small samples and healthy numbers", async () => {
    await sent(10, { status: "failed", errorCode: 131026 });
    await t.ctx.db.update(schema.phoneNumbers).set({ metaQualityRating: "GREEN" });
    expect(await quality.qualityWarnings(t.ctx, actor.workspaceId)).toEqual([]);
  });
});
