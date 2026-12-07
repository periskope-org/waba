import { describe, it, expect, beforeEach, afterEach } from "vitest";
import type { Server } from "node:http";
import { eq } from "drizzle-orm";
import { makeCtx, makeWorkspace, seedNumber } from "./helpers.js";
import type { Actor } from "../src/context.js";
import { schema } from "../src/db/client.js";
import * as msg from "../src/core/messages.js";
import * as tpl from "../src/core/templates.js";
import * as waba from "../src/core/waba.js";
import * as access from "../src/core/access.js";
import * as safety from "../src/core/safety.js";
import { processMetaPayload } from "../src/core/ingest.js";
import { pollEvents } from "../src/core/events.js";
import { buildApp } from "../src/http/app.js";
import { AppError } from "../src/lib/errors.js";

type T = Awaited<ReturnType<typeof makeCtx>>;
let t: T;
let actor: Actor;
const HEALTH0 = { ...safety.HEALTH };

async function code(e: Promise<unknown>) {
  try {
    await e;
  } catch (err) {
    if (!(err instanceof AppError)) throw err;
    return err.code;
  }
  return "no_error";
}

let wamidN = 0;
async function setup(over: Record<string, string> = {}) {
  t = await makeCtx(over);
  actor = await makeWorkspace(t.ctx);
  await seedNumber(t.ctx, actor.workspaceId);
  t.meta.on("POST", /^\/222\/messages$/, () => ({ messages: [{ id: `wamid.out${++wamidN}` }] }));
  t.meta.on("GET", /^\/111\/message_templates$/, (r) =>
    r.query.get("name") === "promo"
      ? { data: [{ id: "tpl_promo", name: "promo", language: "en_US", category: "MARKETING", status: "APPROVED", components: [] }] }
      : { data: [{ id: "tpl_upd", name: "order_update", language: "en_US", category: "UTILITY", status: "APPROVED", components: [] }] },
  );
}
afterEach(async () => {
  Object.assign(safety.HEALTH, HEALTH0);
  await t?.close();
});

const util = (to: string) => msg.sendMessage(t.ctx, actor, { to, message: { type: "template", template_name: "order_update", language: "en_US" } });
const promo = (to: string) => msg.sendMessage(t.ctx, actor, { to, message: { type: "template", template_name: "promo", language: "en_US" } });
const nums = (n: number, from = 0) => Array.from({ length: n }, (_, i) => `1415555${String(1000 + from + i)}`);

const statusFailed = (wamid: string, recipient: string, errCode: number) => ({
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
            statuses: [{ id: wamid, status: "failed", recipient_id: recipient, timestamp: "1796119200", errors: [{ code: errCode, title: "x" }] }],
          },
        },
      ],
    },
  ],
});

describe("sending limits", () => {
  it("caps messages per minute", async () => {
    await setup({ LIMIT_MESSAGES_PER_MINUTE: "3" });
    for (const n of nums(3)) await util(n);
    expect(await code(util(nums(1, 3)[0]!))).toBe("rate_limited");
    t.advance(61_000);
    expect((await util(nums(1, 3)[0]!)).status).toBe("accepted");
  });

  it("caps new conversations per day, but not repeat recipients or open windows", async () => {
    await setup({ LIMIT_NEW_CONVERSATIONS_PER_DAY: "2" });
    const [a, b, c] = nums(3);
    await util(a!);
    await util(b!);
    expect(await code(util(c!))).toBe("daily_limit_reached");
    expect((await util(a!)).status).toBe("accepted"); // already started today
    // c writes in: the window is open, so a template is not a new conversation.
    await processMetaPayload(t.ctx, {
      object: "whatsapp_business_account",
      entry: [
        {
          id: "111",
          changes: [
            {
              field: "messages",
              value: {
                messaging_product: "whatsapp",
                metadata: { phone_number_id: "222" },
                contacts: [{ wa_id: c, profile: { name: "C" } }],
                messages: [{ from: c, id: "wamid.in.c", timestamp: String(Math.floor(t.ctx.now().getTime() / 1000)), type: "text", text: { body: "hi" } }],
              },
            },
          ],
        },
      ],
    });
    expect((await util(c!)).status).toBe("accepted");
    t.advance(24 * 3600_000 + 1000);
    expect((await util(nums(1, 10)[0]!)).status).toBe("accepted");
  });

  it("raises the daily cap once Meta trusts a number", async () => {
    await setup({ LIMIT_NEW_CONVERSATIONS_PER_DAY: "1", LIMIT_NEW_CONVERSATIONS_PER_DAY_TRUSTED: "3" });
    const before = await safety.safetySummary(t.ctx, actor.workspaceId);
    expect(before.limits).toMatchObject({ new_conversations_per_day: 1, trusted: false });
    await t.ctx.db.update(schema.phoneNumbers).set({ metaMessagingLimit: "TIER_2K" }).where(eq(schema.phoneNumbers.metaPhoneNumberId, "222"));
    const after = await safety.safetySummary(t.ctx, actor.workspaceId);
    expect(after.limits).toMatchObject({ new_conversations_per_day: 3, trusted: true });
    for (const n of nums(3)) await util(n);
    expect(await code(util(nums(1, 3)[0]!))).toBe("daily_limit_reached");
  });

  it("caps templates created per day", async () => {
    await setup({ LIMIT_TEMPLATES_PER_DAY: "1" });
    let n = 0;
    t.meta.on("POST", /^\/111\/message_templates$/, () => ({ id: `tpl_new${++n}`, status: "PENDING", category: "UTILITY" }));
    const spec = (name: string) => ({ name, language: "en_US", category: "UTILITY" as const, body: { text: "Your order {{1}} has shipped today.", examples: ["42"] } });
    await tpl.createTemplate(t.ctx, actor, "111", spec("first_one"));
    expect(await code(tpl.createTemplate(t.ctx, actor, "111", spec("second_one")))).toBe("daily_limit_reached");
  });
});

describe("automatic restrictions", () => {
  it("restricts marketing when too many recipients fail, then lifts after 24h", async () => {
    await setup({ OPERATOR_EMAIL: "ops@waba.test" });
    safety.HEALTH.minSample = 4;
    const to = nums(4);
    const sent = [];
    for (const n of to) sent.push(await util(n));
    await processMetaPayload(t.ctx, statusFailed(sent[0]!.wamid!, to[0]!, 131049));
    expect(Object.keys((await safety.safetySummary(t.ctx, actor.workspaceId)).restrictions)).toEqual([]); // 25%: at the line
    await processMetaPayload(t.ctx, statusFailed(sent[1]!.wamid!, to[1]!, 131026));
    const failed = await msg.getMessage(t.ctx, actor.workspaceId, sent[1]!.wamid!);
    expect(failed).toMatchObject({ status: "failed", failed_at: expect.any(String), error_hint: expect.stringMatching(/undeliverable/i) });

    const s = await safety.safetySummary(t.ctx, actor.workspaceId);
    expect(s.restrictions.marketing?.reason).toMatch(/50% of the 4 people/);
    expect(await code(promo(to[2]!))).toBe("marketing_restricted");
    expect((await util(to[2]!)).status).toBe("accepted"); // utility still flows
    const evs = (await pollEvents(t.ctx, actor.workspaceId, {})).events.filter((e) => e.type === "workspace.restricted");
    expect(evs).toHaveLength(1);
    expect(evs[0]!.data).toMatchObject({ scope: "marketing", by: "automatic" });
    expect((t.ctx.mailer as any).sent.at(-1)).toMatchObject({ to: "ops@waba.test" });

    t.advance(24 * 3600_000 + 1000);
    expect(await code(promo(to[2]!))).toBe("opt_in_required"); // restriction lifted; normal rules apply
  });

  it("restricts marketing on a high opt-out rate", async () => {
    await setup();
    safety.HEALTH.minSample = 4;
    const to = nums(4);
    for (const n of to) await util(n);
    await processMetaPayload(t.ctx, {
      object: "whatsapp_business_account",
      entry: [
        {
          id: "111",
          changes: [
            {
              field: "messages",
              value: {
                messaging_product: "whatsapp",
                metadata: { phone_number_id: "222" },
                contacts: [{ wa_id: to[0], profile: { name: "A" } }],
                messages: [{ from: to[0], id: "wamid.stop", timestamp: String(Math.floor(t.ctx.now().getTime() / 1000)), type: "text", text: { body: "STOP" } }],
              },
            },
          ],
        },
      ],
    });
    expect((await safety.safetySummary(t.ctx, actor.workspaceId)).restrictions.marketing?.reason).toMatch(/opted out/);
  });

  it("stops all sending for review after repeated restrictions", async () => {
    await setup();
    safety.HEALTH.maxTemplateRejectionsPerDay = 1;
    await safety.restrict(t.ctx, actor.workspaceId, "marketing", "first", { hours: 1, by: "system" });
    t.advance(2 * 3600_000);
    await safety.restrict(t.ctx, actor.workspaceId, "marketing", "second", { hours: 1, by: "system" });
    t.advance(2 * 3600_000);
    await processMetaPayload(t.ctx, {
      object: "whatsapp_business_account",
      entry: [{ id: "111", changes: [{ field: "message_template_status_update", value: { event: "REJECTED", message_template_id: 9, message_template_name: "x", message_template_language: "en_US", reason: "SPAM" } }] }],
    });
    const s = await safety.safetySummary(t.ctx, actor.workspaceId);
    expect(s.restrictions.templates).toBeTruthy();
    expect(s.restrictions.sending).toMatchObject({ until: null });
    let err: AppError | undefined;
    await util(nums(1)[0]!).catch((e) => (err = e));
    expect(err?.code).toBe("sending_restricted");
    expect(err?.hint).toMatch(/review/);
  });

  it("does not alert twice for the same active restriction", async () => {
    await setup();
    expect(await safety.restrict(t.ctx, actor.workspaceId, "templates", "a", { hours: 24, by: "system" })).toBe(true);
    expect(await safety.restrict(t.ctx, actor.workspaceId, "templates", "b", { hours: 24, by: "system" })).toBe(false);
  });
});

describe("kill switches", () => {
  it("service-wide flags pause sending and onboarding", async () => {
    await setup();
    await safety.setFlags(t.ctx, { sending_disabled: true, onboarding_disabled: true }, "test");
    expect(await code(util(nums(1)[0]!))).toBe("service_paused");
    expect(await code(waba.startOnboarding(t.ctx, actor, { mode: "cloud_api" }))).toBe("service_paused");
    await safety.setFlags(t.ctx, { sending_disabled: false }, "test");
    expect((await util(nums(1)[0]!)).status).toBe("accepted");
  });
});

describe("signup gates", () => {
  it("invite mode needs a single-use code", async () => {
    t = await makeCtx({ SIGNUP_MODE: "invite" });
    expect(await code(access.startEmailChallenge(t.ctx, { email: "a@acme.test", purpose: "signup" }))).toBe("invite_required");
    const [inv] = await safety.createInvites(t.ctx, 1);
    const ch = await access.startEmailChallenge(t.ctx, { email: "a@acme.test", purpose: "signup", inviteCode: inv });
    const otp = (t.mailer.sent.at(-1)!.subject.match(/(\d{6})/) ?? [])[1]!;
    const acct = await access.verifyEmailChallenge(t.ctx, { challengeId: ch.challengeId, code: otp });
    expect(acct.email).toBe("a@acme.test");
    expect(await code(access.startEmailChallenge(t.ctx, { email: "b@acme.test", purpose: "signup", inviteCode: inv }))).toBe("invite_invalid");
    // Existing workspaces sign in without one.
    expect(await code(access.startEmailChallenge(t.ctx, { email: "a@acme.test", purpose: "login" }))).toBe("no_error");
  });

  it("blocks disposable email, closed signups and too many codes from one IP", async () => {
    t = await makeCtx({ LIMIT_SIGNUPS_PER_IP_PER_HOUR: "2" });
    expect(await code(access.startEmailChallenge(t.ctx, { email: "x@mailinator.com", purpose: "signup" }))).toBe("email_not_allowed");
    await access.startEmailChallenge(t.ctx, { email: "a@acme.test", purpose: "signup", ip: "203.0.113.9" });
    await access.startEmailChallenge(t.ctx, { email: "b@acme.test", purpose: "signup", ip: "203.0.113.9" });
    expect(await code(access.startEmailChallenge(t.ctx, { email: "c@acme.test", purpose: "signup", ip: "203.0.113.9" }))).toBe("rate_limited");
    expect(await code(access.startEmailChallenge(t.ctx, { email: "c@acme.test", purpose: "signup", ip: "203.0.113.10" }))).toBe("no_error");
    await safety.setFlags(t.ctx, { signups_disabled: true }, "test");
    expect(await code(access.startEmailChallenge(t.ctx, { email: "d@acme.test", purpose: "signup" }))).toBe("signups_closed");
  });
});

describe("admin API", () => {
  const ADMIN = "a".repeat(40);
  let server: Server;
  let base: string;
  beforeEach(async () => {
    await setup({ ADMIN_TOKEN: ADMIN });
    const app = buildApp(t.ctx);
    await new Promise<void>((r) => (server = app.listen(0, () => r())));
    base = `http://127.0.0.1:${(server.address() as { port: number }).port}/admin`;
  });
  afterEach(() => new Promise<void>((r) => server.close(() => r())));
  const call = (method: string, path: string, body?: unknown, token = ADMIN) =>
    fetch(base + path, { method, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: body ? JSON.stringify(body) : undefined });

  it("needs the admin token", async () => {
    expect((await call("GET", "/health", undefined, "wrong")).status).toBe(401);
    expect((await call("GET", "/health")).status).toBe(200);
  });

  it("restricts, clears, suspends and sets limits", async () => {
    const id = actor.workspaceId;
    let r = await call("POST", `/accounts/${id}/restrict`, { scope: "sending", reason: "manual review" });
    expect((await r.json()).restrictions.sending).toMatchObject({ reason: "manual review", until: null, by: "operator" });
    expect(await code(util(nums(1)[0]!))).toBe("sending_restricted");
    r = await call("POST", `/accounts/${id}/clear`, { scope: "sending" });
    expect((await r.json()).restrictions).toEqual({});

    r = await call("PATCH", `/accounts/${id}/policy`, { new_conversations_per_day: 7, trusted: true });
    expect((await r.json()).limits).toMatchObject({ new_conversations_per_day: 7, trusted: true });

    const key = await access.createApiKey(t.ctx, id, "k");
    expect(await access.verifyApiKey(t.ctx, key.apiKey)).not.toBeNull();
    await call("POST", `/accounts/${id}/suspend`, { reason: "spam reports" });
    expect(await access.verifyApiKey(t.ctx, key.apiKey)).toBeNull();
    const detail = await (await call("GET", `/accounts/${id}`)).json();
    expect(detail.workspace).toMatchObject({ status: "suspended", suspended_reason: "spam reports" });
    expect((await (await call("GET", "/health")).json()).needs_attention[0].id).toBe(id);
    await call("POST", `/accounts/${id}/unsuspend`);
    expect(await access.verifyApiKey(t.ctx, key.apiKey)).not.toBeNull();
  });

  it("issues invites and flips flags", async () => {
    const r = await (await call("POST", "/invites", { count: 3, note: "launch batch" })).json();
    expect(r.codes).toHaveLength(3);
    const f = await (await call("POST", "/flags", { sending_disabled: true })).json();
    expect(f).toMatchObject({ sending_disabled: true, signups_disabled: false });
    expect((await call("POST", "/flags", { nope: true })).status).toBe(400);
  });
});
