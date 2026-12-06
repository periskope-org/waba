import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { eq } from "drizzle-orm";
import { makeCtx, makeWorkspace, seedNumber } from "./helpers.js";
import type { Actor } from "../src/context.js";
import { processMetaPayload } from "../src/core/ingest.js";
import { pollEvents } from "../src/core/events.js";
import * as msg from "../src/core/messages.js";
import * as mm from "../src/core/marketing.js";
import { schema } from "../src/db/client.js";

let t: Awaited<ReturnType<typeof makeCtx>>;
let actor: Actor;
const PHONE = "14155550123";
beforeEach(async () => {
  t = await makeCtx();
  actor = await makeWorkspace(t.ctx);
  await seedNumber(t.ctx, actor.workspaceId, { businessId: "999" });
  t.meta.on("GET", /^\/111\/message_templates$/, (r) => ({
    data: [{ id: "tpl", name: r.query.get("name"), language: "en_US", category: r.query.get("name") === "promo" ? "MARKETING" : "UTILITY", status: "APPROVED", components: [] }],
  }));
  t.meta.on("POST", /^\/222\/messages$/, () => ({ messages: [{ id: "wamid.cloud" + Math.random() }] }));
  t.meta.on("POST", /^\/222\/marketing_messages$/, () => ({ messages: [{ id: "wamid.mm" + Math.random() }] }));
  await msg.recordOptIn(t.ctx, actor, { wa_id: PHONE, source: "checkout box" });
});
afterEach(async () => t.close());

const nowTs = () => String(Math.floor(t.ctx.now().getTime() / 1000));
const wrap = (field: string, value: Record<string, unknown>) => ({ object: "whatsapp_business_account", entry: [{ id: "111", changes: [{ field, value }] }] });
const send = (name: string, extra: Partial<msg.SendInput> = {}) => msg.sendMessage(t.ctx, actor, { to: PHONE, message: { type: "template", template_name: name, language: "en_US" }, ...extra });

describe("Marketing Messages API", () => {
  it("onboards a WABA and then routes only marketing templates through it", async () => {
    t.meta.on("GET", /^\/111$/, () => ({ marketing_messages_onboarding_status: "ELIGIBLE", disable_marketing_messages_on_cloud_api: false }));
    expect(await mm.marketingStatus(t.ctx, actor.workspaceId, "111")).toMatchObject({ status: "ELIGIBLE", marketing_templates_sent_via: "cloud_api" });
    await send("promo");
    expect(t.meta.called("POST", /^\/222\/messages$/).length).toBe(1);

    t.meta.on("POST", /^\/999\/onboard_partners_to_mm_lite$/, () => ({ request_id: "req_1" }));
    expect(await mm.requestOnboarding(t.ctx, actor, "111")).toMatchObject({ status: "REQUEST_SENT" });

    // As Meta sends it: under the business id (999), not the WABA's.
    await processMetaPayload(t.ctx, {
      object: "whatsapp_business_account",
      entry: [{ id: "999", changes: [{ field: "account_update", value: { event: "MM_LITE_TERMS_SIGNED", waba_info: { waba_id: "111", owner_business_id: "999" } } }] }],
    });
    expect((await pollEvents(t.ctx, actor.workspaceId, { types: ["whatsapp_account.marketing_messages_onboarded"] })).events.length).toBe(1);

    const out = await send("promo", { message_activity_sharing: true });
    expect(out).toMatchObject({ sent_via: "marketing_messages_api" });
    const mmCall = t.meta.called("POST", /^\/222\/marketing_messages$/)[0]!;
    expect(mmCall.body).toMatchObject({ to: PHONE, type: "template", product_policy: "CLOUD_API_FALLBACK", message_activity_sharing: true });
    await send("order_update");
    expect(t.meta.called("POST", /^\/222\/messages$/).length).toBe(2);
    expect(t.meta.called("POST", /^\/222\/marketing_messages$/).length).toBe(1);
  });

  it("falls back to the Marketing Messages API when Cloud API refuses marketing (131063)", async () => {
    t.meta.on("POST", /^\/222\/messages$/, () => ({ error: { message: "Marketing disabled on Cloud API", code: 131063 } }), 400);
    const out = await send("promo");
    expect(out).toMatchObject({ sent_via: "marketing_messages_api" });
    // Remembered: the next one goes straight there.
    await send("promo");
    expect(t.meta.called("POST", /^\/222\/messages$/).length).toBe(1);
    expect(t.meta.called("POST", /^\/222\/marketing_messages$/).length).toBe(2);
  });

  it("reports link clicks as events", async () => {
    await processMetaPayload(
      t.ctx,
      wrap("messages", {
        metadata: { phone_number_id: "222" },
        user_actions: [{ action_type: "marketing_messages_link_click", from: PHONE, timestamp: nowTs(), context: { id: "wamid.mm1" }, marketing_messages_link_click_data: { click_component: "CTA_BUTTON", click_id: "c1", tracking_token: "tt" } }],
      }),
    );
    const ev = (await pollEvents(t.ctx, actor.workspaceId, { types: ["message.link_clicked"] })).events[0]!;
    expect(ev.data).toMatchObject({ from: PHONE, wamid: "wamid.mm1", click: { click_id: "c1" } });
  });
});
