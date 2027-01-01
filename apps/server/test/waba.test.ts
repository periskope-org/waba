import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { createHmac } from "node:crypto";
import { makeCtx, makeWorkspace, seedNumber } from "./helpers.js";
import type { Actor } from "../src/context.js";
import { processMetaPayload, verifyMetaSignature } from "../src/core/ingest.js";
import { pollEvents } from "../src/core/events.js";
import * as msg from "../src/core/messages.js";
import * as waba from "../src/core/waba.js";
import * as tpl from "../src/core/templates.js";
import { AppError } from "../src/lib/errors.js";

let t: Awaited<ReturnType<typeof makeCtx>>;
let actor: Actor;
beforeEach(async () => {
  t = await makeCtx();
  actor = await makeWorkspace(t.ctx);
});
afterEach(() => t.close());

const inbound = (from: string, text: string, id = "wamid.in1", ts = 1796119200) => ({
  object: "whatsapp_business_account",
  entry: [
    {
      id: "111",
      changes: [
        {
          field: "messages",
          value: {
            messaging_product: "whatsapp",
            metadata: { display_phone_number: "15550100000", phone_number_id: "222" },
            contacts: [{ wa_id: from, profile: { name: "Jo" } }],
            messages: [{ from, id, timestamp: String(ts), type: "text", text: { body: text } }],
          },
        },
      ],
    },
  ],
});

const approved = (name: string, category: string) => ({
  data: [{ id: `tpl_${name}`, name, language: "en_US", category, status: "APPROVED", components: [] }],
});

async function code(e: Promise<unknown>) {
  try {
    await e;
  } catch (err) {
    return (err as AppError).code;
  }
  return "no_error";
}

describe("Meta webhook ingest", () => {
  it("verifies X-Hub-Signature-256", () => {
    const body = Buffer.from('{"a":1}');
    const sig = "sha256=" + createHmac("sha256", "appsecret").update(body).digest("hex");
    expect(verifyMetaSignature("appsecret", body, sig)).toBe(true);
    expect(verifyMetaSignature("appsecret", body, "sha256=deadbeef")).toBe(false);
    expect(verifyMetaSignature("appsecret", body, undefined)).toBe(false);
  });

  it("turns inbound messages into events, contacts and an open service window", async () => {
    await seedNumber(t.ctx, actor.workspaceId);
    await processMetaPayload(t.ctx, inbound("14155550123", "hi there"));
    await processMetaPayload(t.ctx, inbound("14155550123", "hi there")); // Meta retry → no duplicate
    const { events } = await pollEvents(t.ctx, actor.workspaceId, {});
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: "message.received", phone_number_id: "222", data: { from: "14155550123", profile_name: "Jo", type: "text" } });
    t.advance(0);
    const c = await msg.contactInfo(t.ctx, actor.workspaceId, "222", "+1 415 555 0123");
    expect(c.profile_name).toBe("Jo");
  });

  it("maps statuses, template reviews and offboarding", async () => {
    await seedNumber(t.ctx, actor.workspaceId);
    await processMetaPayload(t.ctx, {
      object: "whatsapp_business_account",
      entry: [
        {
          id: "111",
          changes: [
            { field: "messages", value: { metadata: { phone_number_id: "222" }, statuses: [{ id: "wamid.out1", status: "delivered", timestamp: "1796119200", recipient_id: "1415", pricing: { pricing_model: "PMP", category: "utility" } }] } },
            { field: "message_template_status_update", value: { event: "REJECTED", message_template_id: 99, message_template_name: "promo", message_template_language: "en_US", reason: "INVALID_FORMAT" } },
            { field: "account_update", value: { event: "PARTNER_REMOVED", disconnection_info: { reason: "ACCOUNT_DISCONNECTED" } } },
          ],
        },
      ],
    });
    const types = (await pollEvents(t.ctx, actor.workspaceId, {})).events.map((e) => e.type);
    expect(types).toEqual(["message.delivered", "template.status_updated", "whatsapp_account.disconnected"]);
    await expect(waba.wabaFor(t.ctx, actor.workspaceId, "111")).rejects.toThrow(/disconnected/);
  });

  it("reports a played voice message as message.played", async () => {
    await seedNumber(t.ctx, actor.workspaceId);
    await processMetaPayload(t.ctx, {
      object: "whatsapp_business_account",
      entry: [{ id: "111", changes: [{ field: "messages", value: { metadata: { phone_number_id: "222" }, statuses: [{ id: "wamid.voice1", status: "played", timestamp: "1796119200", recipient_id: "14155550123" }] } }] }],
    });
    const { events } = await pollEvents(t.ctx, actor.workspaceId, {});
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({ type: "message.played", data: { wamid: "wamid.voice1", status: "played", recipient: "14155550123" } });
  });

  it("records coexistence echoes and STOP opt-outs", async () => {
    await seedNumber(t.ctx, actor.workspaceId, { mode: "coexistence" });
    await processMetaPayload(t.ctx, {
      object: "whatsapp_business_account",
      entry: [{ id: "111", changes: [{ field: "smb_message_echoes", value: { metadata: { phone_number_id: "222" }, message_echoes: [{ from: "15550100000", to: "14155550123", id: "wamid.e1", timestamp: "1796119200", type: "text", text: { body: "sent from app" } }] } }] }],
    });
    await processMetaPayload(t.ctx, inbound("14155550123", "STOP", "wamid.stop"));
    const evs = (await pollEvents(t.ctx, actor.workspaceId, {})).events;
    expect(evs.map((e) => e.type)).toEqual(["message.echo", "message.received", "contact.opted_out"]);
    const c = await msg.contactInfo(t.ctx, actor.workspaceId, "222", "14155550123");
    expect(c.do_not_contact).toMatchObject({ reason: "opted_out", scope: "marketing" });
  });
});

describe("sending guardrails", () => {
  beforeEach(async () => {
    await seedNumber(t.ctx, actor.workspaceId);
    t.meta.on("POST", /^\/222\/messages$/, () => ({ messages: [{ id: "wamid.out" + Math.random() }] }));
  });

  it("blocks free-form text outside the 24h window, allows it after the customer writes", async () => {
    expect(await code(msg.sendMessage(t.ctx, actor, { to: "+14155550123", message: { type: "text", text: "hello" } }))).toBe("window_closed");
    await processMetaPayload(t.ctx, inbound("14155550123", "hi", "wamid.x", Math.floor(t.ctx.now().getTime() / 1000)));
    const r = await msg.sendMessage(t.ctx, actor, { to: "+14155550123", message: { type: "text", text: "hello" } });
    expect(r.status).toBe("accepted");
    t.advance(25 * 3600_000);
    expect(await code(msg.sendMessage(t.ctx, actor, { to: "+14155550123", message: { type: "text", text: "again" } }))).toBe("window_closed");
  });

  it("accepts Meta's text shape and refuses text that isn't a string", async () => {
    await processMetaPayload(t.ctx, inbound("14155550123", "hi", "wamid.x", Math.floor(t.ctx.now().getTime() / 1000)));
    const send = (text: unknown) => msg.sendMessage(t.ctx, actor, { to: "+14155550123", message: { type: "text", text: text as string } });
    expect((await send({ body: "hello", preview_url: true })).status).toBe("accepted");
    expect(t.meta.called("POST", /^\/222\/messages$/).at(-1)!.body.text).toEqual({ body: "hello", preview_url: true });
    for (const bad of [undefined, "", 5, { body: 5 }, {}]) expect(await code(send(bad))).toBe("invalid_message");
    expect(t.meta.called("POST", /^\/222\/messages$/)).toHaveLength(1);
  });

  it("requires approved templates and an opt-in for marketing", async () => {
    t.meta.on("GET", /^\/111\/message_templates$/, (r) => (r.query.get("name") === "promo" ? approved("promo", "MARKETING") : approved("order_update", "UTILITY")));
    const send = (name: string) => msg.sendMessage(t.ctx, actor, { to: "14155550123", message: { type: "template", template_name: name, language: "en_US" } });
    expect((await send("order_update")).status).toBe("accepted");
    expect(await code(send("promo"))).toBe("opt_in_required");
    await msg.recordOptIn(t.ctx, actor, { wa_id: "14155550123", source: "checkout checkbox" });
    expect((await send("promo")).status).toBe("accepted");
    const sent = t.meta.called("POST", /^\/222\/messages$/).at(-1)!;
    expect(sent.body).toMatchObject({ messaging_product: "whatsapp", to: "14155550123", type: "template", template: { name: "promo", language: { code: "en_US" } } });
  });

  it("is idempotent", async () => {
    t.meta.on("GET", /^\/111\/message_templates$/, () => approved("order_update", "UTILITY"));
    const input = { to: "14155550123", idempotency_key: "order-42", message: { type: "template" as const, template_name: "order_update", language: "en_US" } };
    const a = await msg.sendMessage(t.ctx, actor, input);
    const b = await msg.sendMessage(t.ctx, actor, input);
    expect(b.id).toBe(a.id);
    expect(t.meta.called("POST", /^\/222\/messages$/)).toHaveLength(1);
  });

  it("builds named template parameters", async () => {
    t.meta.on("GET", /^\/111\/message_templates$/, () => approved("order_update", "UTILITY"));
    await msg.sendMessage(t.ctx, actor, {
      to: "14155550123",
      message: { type: "template", template_name: "order_update", language: "en_US", body_params: { first_name: "Jo", order_id: "42" }, button_url_params: { "0": "track/42" } },
    });
    const body = t.meta.called("POST", /^\/222\/messages$/).at(-1)!.body;
    expect(body.template.components).toEqual([
      { type: "body", parameters: [{ type: "text", parameter_name: "first_name", text: "Jo" }, { type: "text", parameter_name: "order_id", text: "42" }] },
      { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: "track/42" }] },
    ]);
  });

  it("ids Meta doesn't know are a 404, not a 502", async () => {
    t.meta.on("POST", /^\/222\/messages$/, () => ({ error: { code: 100, message: "(#100) Invalid parameter", error_data: { details: "Message ID: wamid.gone does not exist." } } }), 400);
    t.meta.on("GET", /^\/999$/, () => ({ error: { code: 100, error_subcode: 33, message: "Unsupported get request." } }), 400);
    await expect(msg.markRead(t.ctx, actor, "222", "wamid.gone")).rejects.toMatchObject({ code: "not_found", status: 404 });
    await expect(msg.getMediaInfo(t.ctx, actor, undefined, "999")).rejects.toMatchObject({ code: "not_found", status: 404 });
    t.meta.on("GET", /^\/998$/, () => ({ error: { code: 190, message: "Token expired" } }), 400);
    await expect(msg.getMediaInfo(t.ctx, actor, undefined, "998")).rejects.toMatchObject({ code: "meta_190", status: 502 });
  });

  it("surfaces Meta errors with actionable hints", async () => {
    t.meta.on("GET", /^\/111\/message_templates$/, () => approved("order_update", "UTILITY"));
    t.meta.on("POST", /^\/222\/messages$/, () => ({ error: { code: 132001, message: "Template name does not exist in the translation" } }), 400);
    try {
      await msg.sendMessage(t.ctx, actor, { to: "14155550123", message: { type: "template", template_name: "order_update", language: "en_US" } });
      expect.unreachable();
    } catch (e) {
      expect((e as AppError).code).toBe("meta_132001");
      expect((e as AppError).hint).toMatch(/template_list/);
    }
    const [m] = await msg.listMessages(t.ctx, actor.workspaceId, {});
    expect(m!.status).toBe("failed");
    const row = await t.ctx.db.query.messages.findFirst();
    expect(row!.failedAt).toBeInstanceOf(Date);
  });
});

describe("onboarding", () => {
  function fakeSignup(t: Awaited<ReturnType<typeof makeCtx>>) {
    t.meta
      .on("GET", /^\/oauth\/access_token$/, () => ({ access_token: "biz-token-xyz" }))
      .on("GET", /^\/555$/, () => ({ id: "555", name: "Acme Ltd" }))
      .on("POST", /^\/555\/subscribed_apps$/, () => ({ success: true }))
      .on("GET", /^\/666$/, () => ({ id: "666", display_phone_number: "+1 555-010-0001", verified_name: "Acme", quality_rating: "GREEN", status: "CONNECTED" }))
      .on("POST", /^\/666\/register$/, () => ({ success: true }))
      .on("POST", /^\/666\/smb_app_data$/, (r) => ({ request_id: `req-${r.body.sync_type}` }));
  }

  it("holds a workspace to its numbers (2 by default; disconnected ones don't count)", async () => {
    const t = await makeCtx();
    const a = await makeWorkspace(t.ctx);
    await seedNumber(t.ctx, a.workspaceId, { wabaId: "w1", pnId: "p1" });
    expect((await waba.startOnboarding(t.ctx, a, { mode: "cloud_api" })).url).toContain("/onboard/");
    await seedNumber(t.ctx, a.workspaceId, { wabaId: "w2", pnId: "p2" });
    expect(await waba.numberAllowance(t.ctx, a.workspaceId)).toEqual({ used: 2, limit: 2 });
    await expect(waba.startOnboarding(t.ctx, a, { mode: "cloud_api" })).rejects.toMatchObject({ code: "number_limit" });
    const { schema } = await import("../src/db/client.js");
    const { eq } = await import("drizzle-orm");
    await t.ctx.db.update(schema.phoneNumbers).set({ status: "disconnected" }).where(eq(schema.phoneNumbers.metaPhoneNumberId, "p2"));
    expect((await waba.startOnboarding(t.ctx, a, { mode: "cloud_api" })).url).toContain("/onboard/");
    await t.ctx.db.update(schema.workspaces).set({ policy: { numbers: 1 } }).where(eq(schema.workspaces.id, a.workspaceId));
    await expect(waba.startOnboarding(t.ctx, a, { mode: "cloud_api" })).rejects.toMatchObject({ code: "number_limit" });
    await t.close();
  });

  it("says coexistence is coming soon until Meta allows it", async () => {
    const off = await makeCtx({ META_COEX_ENABLED: "false" });
    const a = await makeWorkspace(off.ctx);
    await expect(waba.startOnboarding(off.ctx, a, { mode: "coexistence" })).rejects.toMatchObject({ code: "coexistence_unavailable" });
    expect((await waba.startOnboarding(off.ctx, a, { mode: "cloud_api" })).url).toContain("/onboard/");
    await off.close();
  });

  it("cloud_api: exchanges code, subscribes, registers with a stored PIN", async () => {
    fakeSignup(t);
    const s = await waba.startOnboarding(t.ctx, actor, { mode: "cloud_api" });
    const token = new URL(s.url).pathname.split("/").pop()!;
    await waba.completeOnboarding(t.ctx, token, { code: "c0de", event: "FINISH", wabaId: "555", phoneNumberId: "666", businessId: "777" });
    const st = await waba.getOnboarding(t.ctx, actor.workspaceId, s.onboarding_id);
    expect(st.status).toBe("completed");
    expect(st.steps.map((x) => x.step)).toEqual(["token_exchanged", "waba_saved", "app_subscribed", "phone_saved", "phone_registered"]);
    expect(t.meta.called("GET", /^\/oauth\/access_token$/)[0]!.query.get("code")).toBe("c0de");
    const pin = t.meta.called("POST", /^\/666\/register$/)[0]!.body.pin;
    expect(pin).toMatch(/^\d{6}$/);
    expect((await waba.revealPin(t.ctx, actor, "666")).pin).toBe(pin);
    const [p] = await waba.listPhones(t.ctx, actor.workspaceId);
    expect(p).toMatchObject({ phone_number_id: "666", mode: "cloud_api", registered: true, waba_id: "555" });
    expect((await pollEvents(t.ctx, actor.workspaceId, {})).events.map((e) => e.type)).toEqual(["onboarding.completed"]);
    // Business token is stored encrypted, never in plain text.
    const { schema } = await import("../src/db/client.js");
    const [w] = await t.ctx.db.select().from(schema.whatsappAccounts);
    expect(w!.accessTokenSealed).not.toContain("biz-token-xyz");
  });

  it("cloud_api: a number that already has a two-step PIN asks for it, and registers once it's given", async () => {
    fakeSignup(t);
    t.meta.on("POST", /^\/666\/register$/, (r) => (r.body.pin === "246810" ? { success: true } : { $status: 400, error: { message: "Two step verification PIN Mismatch", code: 133005 } }));
    const s = await waba.startOnboarding(t.ctx, actor, { mode: "cloud_api" });
    const token = new URL(s.url).pathname.split("/").pop()!;
    const done = await waba.completeOnboarding(t.ctx, token, { code: "c0de", event: "FINISH", wabaId: "555", phoneNumberId: "666" });
    expect(done).toMatchObject({ ok: true, needs_pin: true, phone_number_id: "666" });
    expect(done.warnings[0]).toContain("already has a two-step verification PIN");
    expect((await waba.getOnboarding(t.ctx, actor.workspaceId, s.onboarding_id)).steps.at(-1)).toMatchObject({ step: "phone_needs_pin", ok: false });
    expect((await waba.listPhones(t.ctx, actor.workspaceId))[0]!.registered).toBe(false);
    expect(await code(waba.registerPhone(t.ctx, actor, "666", "111111"))).toBe("pin_mismatch");
    expect(await waba.registerPhone(t.ctx, actor, "666", "246810")).toMatchObject({ registered: true });
    expect((await waba.revealPin(t.ctx, actor, "666")).pin).toBe("246810");
    expect((await waba.listPhones(t.ctx, actor.workspaceId))[0]!.registered).toBe(true);
  });

  it("coexistence: skips register and starts contact + history sync", async () => {
    fakeSignup(t);
    const s = await waba.startOnboarding(t.ctx, actor, { mode: "coexistence" });
    const token = new URL(s.url).pathname.split("/").pop()!;
    await waba.completeOnboarding(t.ctx, token, { code: "c0de", event: "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING", wabaId: "555", phoneNumberId: "666" });
    expect(t.meta.called("POST", /^\/666\/register$/)).toHaveLength(0);
    expect(t.meta.called("POST", /^\/666\/smb_app_data$/).map((c) => c.body.sync_type)).toEqual(["smb_app_state_sync", "history"]);
    const [p] = await waba.listPhones(t.ctx, actor.workspaceId);
    expect(p!.mode).toBe("coexistence");
    expect(await code(waba.registerPhone(t.ctx, actor, "666"))).toBe("not_applicable");
    expect(await code(waba.updateProfile(t.ctx, actor, "666", { about: "x" }))).toBe("not_supported_in_coexistence");
  });

  it("coexistence: says when Meta hasn't activated the number, instead of suggesting a sync retry or registration", async () => {
    fakeSignup(t);
    const number = (status: string) => () => ({ id: "666", display_phone_number: "+1 555-010-0001", verified_name: "Acme", status, is_on_biz_app: true });
    t.meta.on("GET", /^\/666$/, number("DISCONNECTED"));
    t.meta.on("POST", /^\/666\/smb_app_data$/, () => ({ $status: 400, error: { message: "(#133010) Account not registered", code: 133010 } }));
    const s = await waba.startOnboarding(t.ctx, actor, { mode: "coexistence" });
    const token = new URL(s.url).pathname.split("/").pop()!;
    const r = await waba.completeOnboarding(t.ctx, token, { code: "c0de", event: "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING", wabaId: "555", phoneNumberId: "666" });
    expect(r.warnings).toHaveLength(1);
    expect(r.warnings[0]).toMatch(/hasn't activated this WhatsApp Business app number/);
    const [p] = await waba.listPhones(t.ctx, actor.workspaceId);
    expect(p).toMatchObject({ status: "connected", meta_status: "DISCONNECTED" });
    expect(await code(waba.coexSync(t.ctx, actor, "666", ["contacts"]))).toBe("number_not_active");
    await expect(waba.registerPhone(t.ctx, actor, "666")).rejects.toMatchObject({ code: "not_applicable", hint: expect.stringMatching(/onboarding_start/) });
    const { setupStatus } = await import("../src/core/setup.js");
    const ready = (await setupStatus(t.ctx, actor.workspaceId)).steps.find((x) => x.id === "number_ready")!;
    expect(ready.status).toBe("todo");
    expect(ready.how).toMatch(/onboarding_start/);
    expect(ready.how).not.toMatch(/phone_register/);

    // Once Meta activates it, the sync works.
    t.meta.on("GET", /^\/666$/, number("CONNECTED"));
    t.meta.on("POST", /^\/666\/smb_app_data$/, () => ({ request_id: "req-1" }));
    expect(await waba.getPhone(t.ctx, actor.workspaceId, "666")).toMatchObject({ meta_status: "CONNECTED" });
    expect(await waba.coexSync(t.ctx, actor, "666", ["contacts", "history"])).toMatchObject({ history: { status: "requested" } });
  });

  it("a code Meta rejects fails the session with a 400, not a 502", async () => {
    fakeSignup(t);
    t.meta.on("GET", /^\/oauth\/access_token$/, () => ({ $status: 400, error: { message: "Invalid verification code format.", code: 100 } }));
    const s = await waba.startOnboarding(t.ctx, actor, { mode: "cloud_api" });
    const token = new URL(s.url).pathname.split("/").pop()!;
    const err = await waba.completeOnboarding(t.ctx, token, { code: "junk", event: "FINISH", wabaId: "555", phoneNumberId: "666" }).catch((e) => e as AppError);
    expect(err).toMatchObject({ code: "invalid_code", status: 400 });
    expect((await waba.getOnboarding(t.ctx, actor.workspaceId, s.onboarding_id)).status).toBe("failed");
  });

  it("refuses to attach a WABA that belongs to another account, and links can't be reused", async () => {
    fakeSignup(t);
    const s1 = await waba.startOnboarding(t.ctx, actor, { mode: "cloud_api" });
    const tok1 = new URL(s1.url).pathname.split("/").pop()!;
    await waba.completeOnboarding(t.ctx, tok1, { code: "a", event: "FINISH", wabaId: "555", phoneNumberId: "666" });
    expect(await code(waba.completeOnboarding(t.ctx, tok1, { code: "a", event: "FINISH", wabaId: "555", phoneNumberId: "666" }))).toBe("invalid_state");

    const other = await makeWorkspace(t.ctx, "intruder@evil.test");
    const s2 = await waba.startOnboarding(t.ctx, other, { mode: "cloud_api" });
    const tok2 = new URL(s2.url).pathname.split("/").pop()!;
    expect(await code(waba.completeOnboarding(t.ctx, tok2, { code: "b", event: "FINISH", wabaId: "555", phoneNumberId: "666" }))).toBe("waba_taken");
    expect((await waba.getOnboarding(t.ctx, other.workspaceId, s2.onboarding_id)).status).toBe("failed");
  });
});

describe("template lint", () => {
  const base = { name: "order_update", language: "en_US", category: "UTILITY" as const };
  const errs = (spec: tpl.TemplateSpec) => tpl.lintTemplate(spec).filter((i) => i.level === "error").map((i) => i.message);

  it("passes a good template and builds named examples", () => {
    const spec = { ...base, body: { text: "Hi {{first_name}}, order {{order_id}} has shipped.", examples: { first_name: "Jo", order_id: "42" } } };
    expect(errs(spec)).toEqual([]);
    expect(tpl.buildComponents(spec)).toEqual([
      { type: "BODY", text: spec.body.text, example: { body_text_named_params: [{ param_name: "first_name", example: "Jo" }, { param_name: "order_id", example: "42" }] } },
    ]);
  });
  it("catches Meta's common rejection reasons", () => {
    expect(errs({ ...base, name: "Order Update", body: { text: "hello" } })[0]).toMatch(/lowercase/);
    expect(errs({ ...base, body: { text: "{{1}} your order shipped", examples: ["a"] } }).join()).toMatch(/start or end/);
    expect(errs({ ...base, body: { text: "Hi {{1}} {{2}} there friend", examples: ["a", "b"] } }).join()).toMatch(/next to each other/);
    expect(errs({ ...base, body: { text: "Hi {{1}}, your {{3}} shipped" , examples: ["a", "b"]} }).join()).toMatch(/sequential/);
    expect(errs({ ...base, body: { text: "Hi {{1}}, your order shipped" } }).join()).toMatch(/example/);
    expect(errs({ ...base, category: "AUTHENTICATION", body: { text: "Your code" } }).join()).toMatch(/OTP/);
  });
  it("warns when a utility template reads like marketing", () => {
    const w = tpl.lintTemplate({ ...base, body: { text: "Big sale this weekend, 20% off everything" } });
    expect(w.some((i) => i.level === "warning" && i.field === "category")).toBe(true);
  });
});
