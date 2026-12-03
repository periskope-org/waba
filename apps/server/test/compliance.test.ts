import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { and, eq } from "drizzle-orm";
import { makeCtx, makeWorkspace, seedNumber } from "./helpers.js";
import type { Actor } from "../src/context.js";
import { processMetaPayload } from "../src/core/ingest.js";
import { pollEvents } from "../src/core/events.js";
import * as msg from "../src/core/messages.js";
import * as compliance from "../src/core/compliance.js";
import * as setup from "../src/core/setup.js";
import { schema } from "../src/db/client.js";
import { AppError } from "../src/lib/errors.js";

let t: Awaited<ReturnType<typeof makeCtx>>;
let actor: Actor;
beforeEach(async () => {
  t = await makeCtx();
  actor = await makeWorkspace(t.ctx);
});
afterEach(async () => t.close());

const nowTs = () => String(Math.floor(t.ctx.now().getTime() / 1000));
const inbound = (from: string, text: string, id: string) => ({
  object: "whatsapp_business_account",
  entry: [{ id: "111", changes: [{ field: "messages", value: { metadata: { phone_number_id: "222" }, contacts: [{ wa_id: from, profile: { name: "Ana" } }], messages: [{ from, id, timestamp: nowTs(), type: "text", text: { body: text } }] } }] }],
});
const failedStatus = (to: string, wamid: string, errCode: number) => ({
  object: "whatsapp_business_account",
  entry: [{ id: "111", changes: [{ field: "messages", value: { metadata: { phone_number_id: "222" }, statuses: [{ id: wamid, status: "failed", recipient_id: to, timestamp: nowTs(), errors: [{ code: errCode, title: "x" }] }] } }] }],
});
const tplRoute = () =>
  t.meta.on("GET", /^\/111\/message_templates$/, (r) => ({
    data: [{ id: `tpl_${r.query.get("name")}`, name: r.query.get("name"), language: "en_US", category: r.query.get("name") === "promo" ? "MARKETING" : "UTILITY", status: "APPROVED", components: [] }],
  }));
async function err(p: Promise<unknown>) {
  try {
    await p;
  } catch (e) {
    return e as AppError;
  }
  throw new Error("expected an error");
}
const send = (to: string, name: string, override?: string) =>
  msg.sendMessage(t.ctx, actor, { to, message: { type: "template", template_name: name, language: "en_US" }, override_suppression_reason: override });

describe("do-not-contact list", () => {
  beforeEach(async () => {
    await seedNumber(t.ctx, actor.workspaceId);
    t.meta.on("POST", /^\/222\/messages$/, () => ({ messages: [{ id: "wamid.out" + Math.random() }] }));
    tplRoute();
  });

  it("adds STOP replies (several languages), lifts on START, and ignores 'cancel'", async () => {
    await processMetaPayload(t.ctx, inbound("14155550123", "Stop", "wamid.a"));
    await processMetaPayload(t.ctx, inbound("5511999990000", "parar", "wamid.b"));
    await processMetaPayload(t.ctx, inbound("919876543210", "cancel", "wamid.c"));
    const list = await compliance.listSuppressions(t.ctx, actor.workspaceId, {});
    expect(list.entries.map((e) => e.wa_id).sort()).toEqual(["14155550123", "5511999990000"]);
    expect(list.entries[0]).toMatchObject({ reason: "opted_out", scope: "marketing", added_by: "customer" });
    const types = (await pollEvents(t.ctx, actor.workspaceId, { types: ["contact.*"] })).events.map((e) => e.type);
    expect(types).toEqual(["contact.opted_out", "contact.opted_out"]);

    await processMetaPayload(t.ctx, inbound("14155550123", "START", "wamid.d"));
    expect(await compliance.activeSuppression(t.ctx, actor.workspaceId, "14155550123")).toBeUndefined();
    // START doesn't lift entries the business added itself.
    await compliance.addSuppressions(t.ctx, actor.workspaceId, "test", { wa_ids: ["+44 7700 900123"], scope: "all", reason: "imported", source: "crm export" });
    await processMetaPayload(t.ctx, inbound("447700900123", "start", "wamid.e"));
    expect(await compliance.activeSuppression(t.ctx, actor.workspaceId, "447700900123")).toBeDefined();
  });

  it("adds people who turned off marketing inside WhatsApp (Meta error 131050)", async () => {
    await processMetaPayload(t.ctx, failedStatus("14155550123", "wamid.f", 131050));
    await processMetaPayload(t.ctx, failedStatus("14155550124", "wamid.g", 131026));
    const list = await compliance.listSuppressions(t.ctx, actor.workspaceId, {});
    expect(list.entries.map((e) => e.wa_id)).toEqual(["14155550123"]);
  });

  it("refuses marketing to listed people unless overridden, and logs the override", async () => {
    await msg.recordOptIn(t.ctx, actor, { wa_id: "14155550123", source: "checkout box" });
    await processMetaPayload(t.ctx, inbound("14155550123", "STOP", "wamid.s"));
    t.advance(25 * 3600_000);
    const e = await err(send("14155550123", "promo"));
    expect(e.code).toBe("do_not_contact");
    expect(e.hint).toMatch(/override/);
    // Utility is still fine for a marketing-only opt-out.
    expect((await send("14155550123", "order_update")).status).toBe("accepted");

    const r = await send("14155550123", "promo", "customer called and asked for the sale catalogue");
    expect(r.status).toBe("accepted");
    expect((r as { warning?: string }).warning).toMatch(/do-not-contact/);
    const logged = await t.ctx.db.select().from(schema.auditLog).where(and(eq(schema.auditLog.workspaceId, actor.workspaceId), eq(schema.auditLog.action, "suppression.overridden")));
    expect(logged).toHaveLength(1);
  });

  it("scope=all blocks templates outside the window but allows replies when they write in", async () => {
    await compliance.addSuppressions(t.ctx, actor.workspaceId, "test", { wa_ids: ["14155550123"], scope: "all", reason: "imported", source: "dnc list" });
    expect((await err(send("14155550123", "order_update"))).code).toBe("do_not_contact");
    await processMetaPayload(t.ctx, inbound("14155550123", "where is my order?", "wamid.q"));
    const r = await msg.sendMessage(t.ctx, actor, { to: "14155550123", message: { type: "text", text: "On its way!" } });
    expect(r.status).toBe("accepted");
    expect((await err(send("14155550123", "promo"))).code).toBe("do_not_contact");
    const c = await msg.contactInfo(t.ctx, actor.workspaceId, "222", "14155550123");
    expect(c.can_send).toMatch(/replies only/);
  });

  it("imports opt-ins, skipping listed people and bad rows; a new opt-in lifts the person's own STOP", async () => {
    await compliance.addSuppressions(t.ctx, actor.workspaceId, "test", { wa_ids: ["14155550199"], scope: "all", reason: "complaint", source: "angry email" });
    const r = await compliance.importOptIns(t.ctx, actor, [
      { wa_id: "+1 415 555 0100", source: "checkout checkbox", opted_in_at: "2026-10-01T00:00:00Z" },
      { wa_id: "14155550199", source: "checkout checkbox" },
      { wa_id: "123", source: "checkout checkbox" },
      { wa_id: "14155550101", source: "x" },
      { wa_id: "14155550102", source: "signup", opted_in_at: "2999-01-01" },
    ]);
    expect(r.recorded).toBe(1);
    expect(r.skipped_do_not_contact).toEqual(["14155550199"]);
    expect(r.invalid).toHaveLength(3);

    await processMetaPayload(t.ctx, inbound("14155550100", "unsubscribe", "wamid.u"));
    const after = await msg.recordOptIn(t.ctx, actor, { wa_id: "14155550100", source: "re-subscribed on website" });
    expect(after.do_not_contact).toBeNull();
    expect(after.note).toMatch(/takes them off/);
    const kept = await msg.recordOptIn(t.ctx, actor, { wa_id: "14155550199", source: "website" });
    expect(kept.do_not_contact).not.toBeNull();
  });

  it("erases a contact: redacts content, keeps them on the list for everything", async () => {
    await processMetaPayload(t.ctx, inbound("14155550123", "my address is 1 Main St", "wamid.p"));
    const r = await compliance.eraseContact(t.ctx, actor, "+1 (415) 555-0123");
    expect(r.messages_redacted).toBe(1);
    expect(r.events_redacted).toBeGreaterThanOrEqual(1);
    const rows = await t.ctx.db.select().from(schema.messages).where(eq(schema.messages.address, "14155550123"));
    expect(JSON.stringify(rows[0]!.payload)).not.toContain("Main St");
    const evs = (await pollEvents(t.ctx, actor.workspaceId, {})).events;
    expect(JSON.stringify(evs)).not.toContain("Main St");
    expect(await compliance.activeSuppression(t.ctx, actor.workspaceId, "14155550123")).toMatchObject({ scope: "all", reason: "erased" });
  });

  it("counts customer opt-outs toward the health check", async () => {
    await processMetaPayload(t.ctx, inbound("14155550123", "STOP", "wamid.h"));
    await compliance.addSuppressions(t.ctx, actor.workspaceId, "test", { wa_ids: ["14155550124"], scope: "all", reason: "imported", source: "list" });
    expect(await compliance.optOutsSince(t.ctx, actor.workspaceId, new Date(t.ctx.now().getTime() - 3600_000))).toBe(1);
  });
});

describe("guided setup", () => {
  const step = (s: setup.SetupStatus, id: string) => s.steps.find((x) => x.id === id)!;

  it("starts with the interview, then recommends a mode and hands the Facebook step to the human", async () => {
    let s = await setup.setupStatus(t.ctx, actor.workspaceId);
    expect(s.complete).toBe(false);
    expect(s.next).toMatchObject({ step: "profile", who: "agent" });

    s = await setup.setProfile(t.ctx, actor.workspaceId, "test", { use_cases: ["support", "notifications"], number_situation: "on_business_app", country: "IN", test_wa_id: "+91 98765 43210" });
    expect(s.next).toMatchObject({ step: "connect_whatsapp", who: "human" });
    expect(s.next!.how).toMatch(/mode=coexistence/);
    expect(step(s, "contacts").status).toBe("todo");
    expect(step(s, "payment_method").required).toBe(true);
  });

  it("support-only workspaces don't need templates, contacts or a card", async () => {
    const s = await setup.setProfile(t.ctx, actor.workspaceId, "test", { use_cases: ["support"], number_situation: "new_number", country: "US" });
    for (const id of ["templates", "contacts", "payment_method"]) expect(step(s, id).status).toBe("not_needed");
  });

  it("derives progress from data and lets the human confirm what we can't see", async () => {
    await setup.setProfile(t.ctx, actor.workspaceId, "test", { use_cases: ["marketing"], number_situation: "new_number", country: "BR" });
    await seedNumber(t.ctx, actor.workspaceId);
    await t.ctx.db.update(schema.phoneNumbers).set({ metaStatus: "CONNECTED", metaNameStatus: "APPROVED" });
    let s = await setup.setupStatus(t.ctx, actor.workspaceId);
    expect(step(s, "connect_whatsapp").status).toBe("done");
    expect(step(s, "number_ready").status).toBe("done");
    expect(s.next!.step).toBe("receive_events");

    s = await setup.confirmStep(t.ctx, actor.workspaceId, "test", "payment_method", "done", "added a Visa");
    expect(step(s, "payment_method").status).toBe("done");
    await expect(setup.confirmStep(t.ctx, actor.workspaceId, "test", "templates", "done")).rejects.toThrow(/checked automatically/);

    // A number that drops off goes back to todo by itself.
    await t.ctx.db.update(schema.phoneNumbers).set({ metaStatus: "DISCONNECTED" });
    s = await setup.setupStatus(t.ctx, actor.workspaceId);
    expect(step(s, "number_ready").status).toBe("todo");
  });
});
