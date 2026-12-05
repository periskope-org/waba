import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { makeCtx, makeWorkspace, seedNumber } from "./helpers.js";
import type { Actor } from "../src/context.js";
import { processMetaPayload } from "../src/core/ingest.js";
import { pollEvents } from "../src/core/events.js";
import * as bc from "../src/core/broadcasts.js";
import * as compliance from "../src/core/compliance.js";
import * as msg from "../src/core/messages.js";
import { schema } from "../src/db/client.js";

let t: Awaited<ReturnType<typeof makeCtx>>;
let actor: Actor;
let n = 0;
beforeEach(async () => {
  t = await makeCtx();
  actor = await makeWorkspace(t.ctx);
  await seedNumber(t.ctx, actor.workspaceId);
  t.meta.on("POST", /^\/222\/messages$/, (r) => ({ messages: [{ id: `wamid.${r.body.to}.${++n}` }] }));
  t.meta.on("GET", /^\/111\/message_templates$/, (r) => ({
    data: [{ id: `tpl_${r.query.get("name")}`, name: r.query.get("name"), language: "en_US", category: r.query.get("name") === "promo" ? "MARKETING" : "UTILITY", status: "APPROVED", components: [] }],
  }));
});
afterEach(async () => t.close());

const people = (count: number, from = 1) => Array.from({ length: count }, (_, i) => ({ wa_id: `+1415555${String(from + i).padStart(4, "0")}`, body_params: [`Name ${i}`] }));
const status = (wamid: string, s: string, to: string, code?: number) => ({
  object: "whatsapp_business_account",
  entry: [
    {
      id: "111",
      changes: [{ field: "messages", value: { metadata: { phone_number_id: "222" }, statuses: [{ id: wamid, status: s, recipient_id: to, timestamp: String(Math.floor(t.ctx.now().getTime() / 1000)), ...(code ? { errors: [{ code, title: "Undeliverable" }] } : {}) }] } }],
    },
  ],
});
/** Run the engine like the worker would, a minute at a time. */
async function run(id: string, minutes: number, until?: (s: string) => boolean) {
  for (let i = 0; i < minutes; i++) {
    await bc.tickBroadcasts(t.ctx);
    const b = await bc.getBroadcast(t.ctx, actor.workspaceId, id);
    if (until?.(b.status)) return b;
    t.advance(61_000);
  }
  return bc.getBroadcast(t.ctx, actor.workspaceId, id);
}
const rows = (id: string) => t.ctx.db.select().from(schema.broadcastRecipients).where(eq(schema.broadcastRecipients.broadcastId, id));

describe("broadcasts", () => {
  it("drafts with a preflight, tests first, then ramps to completion", async () => {
    const d = await bc.createBroadcast(t.ctx, actor, { name: "Order reminder", template_name: "order_update", language: "en_US", recipients: people(120) });
    expect(d.status).toBe("draft");
    expect(d.preflight).toMatchObject({ recipients: 120, will_send: 120 });
    expect(t.meta.called("POST", /messages$/)).toHaveLength(0);

    await bc.startBroadcast(t.ctx, actor, d.id);
    let b = await bc.getBroadcast(t.ctx, actor.workspaceId, d.id);
    expect(b.status).toBe("testing");
    expect(b.test.size).toBe(20);

    // Test batch goes out at the starting rate (10/min), then waits 15 minutes.
    b = await run(d.id, 3);
    expect(b.test_batch!.sent).toBe(20);
    expect(b.stats.sent).toBe(20);
    expect(b.waiting).toMatch(/Waiting 15 minutes/);

    b = await run(d.id, 60, (s) => s === "completed");
    expect(b.status).toBe("completed");
    expect(b.stats.sent).toBe(120);
    // Every recipient got their own variables, through the normal send path.
    const sent = t.meta.called("POST", /messages$/);
    expect(sent).toHaveLength(120);
    expect(sent[0]!.body.template.components[0].parameters[0].text).toBe("Name 0");
    // Names our Messaging account, so Meta bills it and not another app's account on the same number.
    expect(sent[0]!.body.messaging_account_id).toMatch(/\S/);
    const types = (await pollEvents(t.ctx, actor.workspaceId, { types: ["broadcast.*"] })).events.map((e) => e.type);
    expect(types).toEqual(["broadcast.started", "broadcast.test_completed", "broadcast.completed"]);
  });

  it("skips people on the do-not-contact list and marketing without opt-in", async () => {
    const list = people(5);
    await compliance.addSuppressions(t.ctx, actor.workspaceId, "test", { wa_ids: [list[0]!.wa_id], scope: "marketing", reason: "opted_out", source: "STOP" });
    for (const p of list.slice(1, 3)) await msg.recordOptIn(t.ctx, actor, { wa_id: p.wa_id, source: "checkout" });
    const d = await bc.createBroadcast(t.ctx, actor, { name: "Sale", template_name: "promo", language: "en_US", recipients: list });
    expect(d.preflight!.will_skip).toEqual({ do_not_contact: 1, no_opt_in: 3 });
    expect(d.preflight!.warnings.join(" ")).toMatch(/no recorded marketing opt-in/);
    await bc.startBroadcast(t.ctx, actor, d.id);
    const b = await run(d.id, 3, (s) => s === "completed");
    expect(b.stats).toMatchObject({ sent: 2, skipped: 3 });
    const skipped = await bc.listRecipients(t.ctx, actor.workspaceId, d.id, { status: "skipped" });
    expect(skipped.recipients.map((r) => r.reason).sort()).toEqual(["do_not_contact", "opt_in_required", "opt_in_required"]);
  });

  it("pauses itself after the test batch when too many messages fail", async () => {
    const d = await bc.createBroadcast(t.ctx, actor, { name: "Stale list", template_name: "order_update", language: "en_US", recipients: people(200), test_wait_minutes: 10 });
    await bc.startBroadcast(t.ctx, actor, d.id);
    await run(d.id, 3);
    const test = (await rows(d.id)).filter((r) => r.batch === "test" && r.status === "sent");
    expect(test).toHaveLength(20);
    for (const r of test.slice(0, 6)) await processMetaPayload(t.ctx, status(r.wamid!, "failed", r.address, 131026));
    for (const r of test.slice(6)) await processMetaPayload(t.ctx, status(r.wamid!, "delivered", r.address));
    const b = await run(d.id, 15, (s) => s === "paused");
    expect(b.status).toBe("paused");
    expect(b.paused_by).toBe("system");
    expect(b.pause_reason).toMatch(/Test batch: 30% of 20 messages failed/);
    expect(b.test_batch).toMatchObject({ failed: 6, delivered: 14 });
    expect(t.meta.called("POST", /messages$/)).toHaveLength(20);
  });

  it("waits for approval after the test when asked, and pauses on opt-outs mid-run", async () => {
    const d = await bc.createBroadcast(t.ctx, actor, {
      name: "Launch",
      template_name: "order_update",
      language: "en_US",
      recipients: people(150),
      approve_after_test: true,
      rules: { max_opt_out_rate: 0.05, min_sample: 30 },
    });
    await bc.startBroadcast(t.ctx, actor, d.id);
    let b = await run(d.id, 30, (s) => s === "awaiting_approval");
    expect(b.status).toBe("awaiting_approval");
    const sentBefore = t.meta.called("POST", /messages$/).length;
    await run(d.id, 3);
    expect(t.meta.called("POST", /messages$/)).toHaveLength(sentBefore);

    await bc.resumeBroadcast(t.ctx, actor.workspaceId, "test", d.id);
    b = await run(d.id, 2);
    expect(b.status).toBe("running");
    // Several people reply STOP.
    const sent = (await rows(d.id)).filter((r) => r.status === "sent").slice(0, 4);
    for (const [i, r] of sent.entries())
      await processMetaPayload(t.ctx, {
        object: "whatsapp_business_account",
        entry: [{ id: "111", changes: [{ field: "messages", value: { metadata: { phone_number_id: "222" }, messages: [{ from: r.address, id: `wamid.stop${i}`, timestamp: String(Math.floor(t.ctx.now().getTime() / 1000)), type: "text", text: { body: "STOP" } }] } }] }],
      });
    b = await run(d.id, 3, (s) => s === "paused");
    expect(b.status).toBe("paused");
    expect(b.pause_reason).toMatch(/opted out/);
    expect(b.stats.opted_out).toBe(4);
  });

  it("holds when the daily limit is reached and continues later; can be cancelled", async () => {
    await t.ctx.db.update(schema.workspaces).set({ policy: { new_conversations_per_day: 25 } }).where(eq(schema.workspaces.id, actor.workspaceId));
    const d = await bc.createBroadcast(t.ctx, actor, { name: "Big", template_name: "order_update", language: "en_US", recipients: people(40), test_size: 0 });
    expect(d.preflight!.warnings.join(" ")).toMatch(/25 new conversations a day/);
    await bc.startBroadcast(t.ctx, actor, d.id);
    let b = await run(d.id, 6);
    expect(b.status).toBe("running");
    expect(b.stats.sent).toBe(25);
    expect(b.waiting).toMatch(/Daily limit/);
    await bc.cancelBroadcast(t.ctx, actor.workspaceId, "test", d.id);
    b = await bc.getBroadcast(t.ctx, actor.workspaceId, d.id);
    expect(b.status).toBe("cancelled");
    expect(b.stats.skipped).toBe(15);
  });

  it("tracks delivery, reads and replies per recipient", async () => {
    const d = await bc.createBroadcast(t.ctx, actor, { name: "Small", template_name: "order_update", language: "en_US", recipients: people(3), test_size: 0 });
    await bc.startBroadcast(t.ctx, actor, d.id);
    await run(d.id, 2, (s) => s === "completed");
    const [a, b2] = await rows(d.id);
    await processMetaPayload(t.ctx, status(a!.wamid!, "delivered", a!.address));
    await processMetaPayload(t.ctx, status(a!.wamid!, "read", a!.address));
    await processMetaPayload(t.ctx, status(b2!.wamid!, "read", b2!.address));
    await processMetaPayload(t.ctx, status(b2!.wamid!, "delivered", b2!.address)); // late, out of order: stays read
    await processMetaPayload(t.ctx, {
      object: "whatsapp_business_account",
      entry: [{ id: "111", changes: [{ field: "messages", value: { metadata: { phone_number_id: "222" }, messages: [{ from: a!.address, id: "wamid.reply", timestamp: String(Math.floor(t.ctx.now().getTime() / 1000) + 5), type: "text", text: { body: "Thanks!" } }] } }] }],
    });
    const s = (await bc.getBroadcast(t.ctx, actor.workspaceId, d.id)).stats;
    expect(s).toMatchObject({ sent: 3, delivered: 2, read: 2, replied: 1 });
    expect(s.rates.reply).toBeCloseTo(0.333, 2);
  });
});
