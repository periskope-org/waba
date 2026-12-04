import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { Actor } from "../src/context.js";
import { processMetaPayload } from "../src/core/ingest.js";
import * as notices from "../src/core/notices.js";
import { makeCtx, makeWorkspace, seedNumber } from "./helpers.js";

let t: Awaited<ReturnType<typeof makeCtx>>;
let actor: Actor;
beforeEach(async () => {
  t = await makeCtx();
  actor = await makeWorkspace(t.ctx);
});
afterEach(() => t.close());

const wrap = (field: string, value: Record<string, unknown>) => ({ object: "whatsapp_business_account", entry: [{ id: "111", changes: [{ field, value }] }] });

describe("notices", () => {
  it("lets an agent post one, updates it by dedupe key, lists most urgent first and resolves it", async () => {
    await seedNumber(t.ctx, actor.workspaceId);
    const a = await notices.postFromAgent(t.ctx, actor, { title: "Add a payment method", body: "Templates fail without one.", dedupe_key: "pay" });
    expect(a.created).toBe(true);
    const again = await notices.postFromAgent(t.ctx, actor, { title: "Add a payment method in WhatsApp Manager", dedupe_key: "pay", phone_number_id: "222" });
    expect(again.created).toBe(false);
    expect(again.notice.id).toBe(a.notice.id);
    await notices.postFromAgent(t.ctx, actor, { severity: "urgent", title: "Customer threatened legal action" });

    const open = await notices.listNotices(t.ctx, actor.workspaceId);
    expect(open.map((n) => n.title)).toEqual(["Customer threatened legal action", "Add a payment method in WhatsApp Manager"]);
    expect(open[1]).toMatchObject({ number: { phone_number_id: "222" }, posted_by: "An API key" });
    expect(open[1]!.prompt).toContain("Add a payment method");

    await notices.closeNotice(t.ctx, actor.workspaceId, a.notice.id, "api_key:x", "resolved", "Card added");
    expect((await notices.listNotices(t.ctx, actor.workspaceId)).map((n) => n.title)).toEqual(["Customer threatened legal action"]);
    expect((await notices.listNotices(t.ctx, actor.workspaceId, { status: "closed" }))[0]).toMatchObject({ status: "resolved", resolution: "Card added" });

    // A closed key can be posted again as a new notice.
    expect((await notices.postFromAgent(t.ctx, actor, { title: "Payment failed again", dedupe_key: "pay" })).created).toBe(true);
  });

  it("posts and clears notices from Meta: rejected templates, disconnects, alerts", async () => {
    await seedNumber(t.ctx, actor.workspaceId);
    const tpl = (event: string) => wrap("message_template_status_update", { event, message_template_id: 9, message_template_name: "order_update", message_template_language: "en_US", reason: event === "REJECTED" ? "PROMOTIONAL" : "NONE" });
    await processMetaPayload(t.ctx, tpl("REJECTED"));
    await processMetaPayload(t.ctx, tpl("REJECTED"));
    let open = await notices.listNotices(t.ctx, actor.workspaceId);
    expect(open).toHaveLength(1);
    expect(open[0]).toMatchObject({ severity: "warning", title: "Template order_update was rejected", posted_by: "waba.cloud" });
    expect(open[0]!.body).toContain("promotional");
    await processMetaPayload(t.ctx, tpl("APPROVED"));
    expect(await notices.listNotices(t.ctx, actor.workspaceId)).toEqual([]);

    await processMetaPayload(t.ctx, wrap("account_alerts", { entity_type: "WABA", entity_id: "111", alert_info: { alert_severity: "CRITICAL", alert_status: "ACTIVE", alert_type: "PAYMENT_METHOD_MISSING", alert_description: "Add a payment method to keep sending" } }));
    open = await notices.listNotices(t.ctx, actor.workspaceId);
    expect(open[0]).toMatchObject({ severity: "urgent", title: "Add a payment method to keep sending" });

    await processMetaPayload(t.ctx, wrap("account_update", { event: "PARTNER_REMOVED" }));
    open = await notices.listNotices(t.ctx, actor.workspaceId);
    expect(open.find((n) => n.title.endsWith("was disconnected"))).toMatchObject({ severity: "urgent", posted_by: "waba.cloud" });
  });
});
