import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import type { Ctx, Actor } from "../context.js";
import { AppError } from "../lib/errors.js";
import { addTool, READ, WRITE, WRITE_IDEMPOTENT, DESTRUCTIVE, type ToolDef } from "./kit.js";
import * as safety from "../core/safety.js";
import * as access from "../core/access.js";
import * as waba from "../core/waba.js";
import * as tpl from "../core/templates.js";
import * as msg from "../core/messages.js";
import * as events from "../core/events.js";
import * as hooks from "../core/webhooks.js";
import * as setup from "../core/setup.js";
import * as compliance from "../core/compliance.js";
import * as bc from "../core/broadcasts.js";
import * as quality from "../core/quality.js";
import * as mm from "../core/marketing.js";
import * as team from "../core/team.js";
import * as consoleData from "../core/console.js";
import * as notices from "../core/notices.js";
import { requestConsoleLink } from "../core/loginlinks.js";
import { GUIDE } from "./guide.js";
import { COOKBOOKS } from "./cookbooks.js";

export const SERVER_INSTRUCTIONS = `
This server manages WhatsApp Business (Cloud API and Coexistence) for the signed-in workspace.
Typical flow:
1. setup_status → a checklist worked out from live data, with the next step, who does it (you, the human, or Meta) and how. Follow it until complete; workspace_get also shows the next step.
2. onboarding_start(mode) → give the returned url to the human (they must log into Facebook themselves), then poll onboarding_status.
3. phone_list → pick a phone_number_id. template_list / template_create to manage templates.
4. message_send. Outside the 24h service window only APPROVED templates can be sent; marketing templates need a recorded opt-in (contact_record_opt_in / contact_import_opt_ins).
Do-not-contact list: people who replied STOP, turned off marketing in WhatsApp, or were added with suppression_add are refused (error do_not_contact). Don't work around it; only pass override_suppression_reason when the human insists after you've warned them.
5. Receive inbound messages and status updates with events_poll (cursor-based), or register a webhook with webhook_create.
Limits: the workspace has a per-minute rate, a daily cap on new conversations (templates to people who haven't written in 24h) and a daily template cap; workspace_get shows them with today's usage. For more than a handful of template sends, use broadcast_create/broadcast_start: the server paces them, tests first and pauses on trouble. Don't loop message_send. High failure or opt-out rates restrict marketing automatically for 24h.
To show the person the console, call console_login_link and give them the link (no password or code needed).
Team: team_list shows who has access. team_invite, team_resend_invite, team_set_role, team_remove and workspace_rename work only for a signed-in owner or admin (OAuth, not an API key). Ask the person for the exact email and role; never guess.
Errors include a "hint" field: follow it. Always pass idempotency_key to message_send when you might retry.
`.trim();

const confirm = z.literal(true).describe("Must be true. Confirms you understand this cannot be undone.");
const phoneId = z.string().optional().describe("phone_number_id to use. Optional when the workspace has exactly one number.");
const wabaId = z.string().describe("WhatsApp Business Account id (from whatsapp_account_list).");

export function buildMcpServer(ctx: Ctx): McpServer {
  const server = new McpServer(
    { name: "waba", title: ctx.cfg.SERVICE_NAME, version: "0.1.0" },
    { instructions: SERVER_INSTRUCTIONS, capabilities: { logging: {} } },
  );
  const actorOf = (extra: any): Actor => {
    const a = extra?.authInfo?.extra?.actor as Actor | undefined;
    if (!a) throw new AppError("unauthenticated", "No credential on this request.", "Connect with OAuth or pass an API key as a Bearer token.", 401);
    return a;
  };
  registerTools(ctx, (name, def) => addTool(server, ctx, actorOf, name, def));

  // ───────────── Resources & prompts ─────────────
  server.registerResource("guide", "waba://guide", { title: "How to use this server", mimeType: "text/markdown", description: "Workflow guide, policies and limits." }, async (uri) => ({
    contents: [{ uri: uri.href, mimeType: "text/markdown", text: GUIDE }],
  }));
  server.registerResource("event-types", "waba://event-types", { title: "Event types", mimeType: "application/json" }, async (uri) => ({
    contents: [{ uri: uri.href, mimeType: "application/json", text: JSON.stringify(events.EVENT_TYPES, null, 2) }],
  }));
  for (const c of COOKBOOKS) {
    server.registerResource(`cookbook-${c.name}`, `waba://cookbook/${c.name}`, { title: c.title, mimeType: "text/markdown", description: c.summary }, async (uri) => ({
      contents: [{ uri: uri.href, mimeType: "text/markdown", text: c.body }],
    }));
    server.registerPrompt(
      `cookbook_${c.name.replace(/-/g, "_")}`,
      { title: c.title, description: c.summary, argsSchema: { details: z.string().optional().describe("Anything specific about what you want") } },
      ({ details }) => ({
        messages: [
          {
            role: "user",
            content: {
              type: "text",
              text: `${c.task} using waba.cloud${details ? `: ${details}` : "."} Follow this playbook, do the work with the waba tools, and ask me only for decisions and approvals.\n\n${c.body}`,
            },
          },
        ],
      }),
    );
  }
  server.registerPrompt(
    "connect_whatsapp",
    { title: "Connect a WhatsApp number", description: "Walk the user through connecting a number (Cloud API or Coexistence)." },
    () => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text:
              "Help me connect a WhatsApp Business number. First call workspace_get. Ask me whether I want to keep using the WhatsApp Business app on my phone (coexistence) or move the number fully to the API (cloud_api) — explain the trade-off in two lines. " +
              "Then call onboarding_start, give me the link, and poll onboarding_status until it completes. Finally summarise the number's status and suggest next steps (template, webhook).",
          },
        },
      ],
    }),
  );
  server.registerPrompt(
    "create_template",
    { title: "Draft and submit a template", description: "Draft a compliant template, validate it, and submit it.", argsSchema: { purpose: z.string() } },
    ({ purpose }) => ({
      messages: [
        {
          role: "user",
          content: {
            type: "text",
            text: `Draft a WhatsApp message template for: ${purpose}. Choose the correct category (be honest: promotional = MARKETING). Run template_validate, fix every error, show me the final version, and only call template_create after I approve.`,
          },
        },
      ],
    }),
  );
  return server;
}

/** Receives each tool definition: the MCP server registers it, the HTTP API and the docs collect it. */
export type ToolSink = <S extends Record<string, z.ZodType>>(name: string, def: ToolDef<S>) => void;

/** Every tool, in display order. Shared by MCP (/mcp), the HTTP API (/v1/<tool>) and the API reference. */
export function registerTools(ctx: Ctx, t: ToolSink) {

  // ───────────── Account ─────────────
  t("workspace_get", {
    title: "Get workspace overview",
    description:
      "Who you are signed in as, what is connected (WABAs, numbers, webhooks), your sending limits and today's usage, any restriction on the workspace, and the recommended next step. Call this first.",
    input: {},
    hints: READ,
    run: async (_a, actor) => {
      const acct = await access.getWorkspace(ctx, actor.workspaceId);
      const ws = await waba.listWabas(ctx, actor.workspaceId);
      const eps = await hooks.listEndpoints(ctx, actor.workspaceId);
      const numbers = ws.flatMap((w) => w.phone_numbers);
      const s = await safety.safetySummary(ctx, actor.workspaceId);
      const restricted = Object.keys(s.restrictions);
      const st = await setup.setupStatus(ctx, actor.workspaceId);
      const warns = (await quality.qualityWarnings(ctx, actor.workspaceId)).filter((w) => w.severity !== "info");
      const next = restricted.length
        ? `Restricted: ${restricted.join(", ")}. Read restrictions for the reason and when it lifts, and tell the human. Do not retry restricted actions before then.`
        : !st.complete && st.next
        ? `Setup ${st.progress}. Next: ${st.next.title} (${st.next.who}). ${st.next.how ?? ""} Call setup_status for the full checklist.`.trim()
        : !ws.length
        ? "No WhatsApp number yet. Ask the human whether to use a new number (cloud_api) or keep their WhatsApp Business app (coexistence), then call onboarding_start."
        : !eps.length
          ? "Connected. To receive messages, call events_poll regularly or register a webhook with webhook_create."
          : "All set. Use message_send, template_list and events_poll.";
      return {
        workspace: { id: acct.id, name: acct.name, status: acct.status, message_retention_days: acct.messageRetentionDays, created_at: acct.createdAt.toISOString() },
        credential: { via: actor.via, scopes: actor.scopes, signed_in_as: actor.userId ? await team.userEmail(ctx, actor.userId) : null },
        whatsapp_accounts: ws.map((w) => ({ waba_id: w.waba_id, name: w.name, status: w.status, numbers: w.phone_numbers.length })),
        phone_numbers: numbers,
        webhook_endpoints: eps.length,
        limits: s.limits,
        usage: s.usage,
        restrictions: s.restrictions,
        setup: { complete: st.complete, progress: st.progress, waiting_on_human: st.waiting_on_human },
        quality_warnings: warns.map((w) => ({ severity: w.severity, title: w.title, what_to_do: w.what_to_do })),
        next,
      };
    },
  });

  t("console_login_link", {
    title: "Get a console sign-in link",
    description:
      "A one-time link that opens the waba.cloud console (numbers, logs, webhooks, API keys, team) already signed in. Use it whenever the person wants to see or check something in the console. " +
      "Connected through OAuth: returns the link for the person who connected; give it to them. Connected with an API key: pass `email` of a workspace member and we email them the link. Links work once and expire in 10 minutes.",
    input: { email: z.string().email().optional().describe("Only for API-key connections: the member to email a sign-in link to.") },
    hints: WRITE,
    run: (a, actor) => requestConsoleLink(ctx, actor, a),
  });
  t("apikey_create", {
    title: "Create API key",
    description: "Create an API key for headless use (servers, CI, other agents). The key is shown once; store it securely.",
    input: { name: z.string().min(1).max(80).describe("Label so the human can tell keys apart, e.g. 'support-bot prod'.") },
    hints: WRITE,
    run: async (a, actor) => {
      const k = await access.createApiKey(ctx, actor.workspaceId, a.name, actor.scopes);
      await access.audit(ctx, actor.workspaceId, access.actorLabel(actor), "apikey.created", k.id);
      return { ...k, warning: "This is the only time the full key is shown." };
    },
  });
  t("apikey_list", { title: "List API keys", description: "List active API keys (prefix only).", input: {}, hints: READ, run: async (_a, actor) => ({ keys: await access.listApiKeys(ctx, actor.workspaceId) }) });
  t("apikey_revoke", {
    title: "Revoke API key",
    description: "Permanently revoke an API key. Anything using it stops working immediately.",
    input: { key_id: z.string(), confirm },
    hints: DESTRUCTIVE,
    run: async (a, actor) => {
      const r = await access.revokeApiKey(ctx, actor.workspaceId, a.key_id);
      await access.audit(ctx, actor.workspaceId, access.actorLabel(actor), "apikey.revoked", a.key_id);
      return r;
    },
  });
  t("workspace_rename", {
    title: "Rename workspace",
    description: "Change the workspace's name, shown in the console and in invite emails. Owners and admins only, and only when connected as a person (OAuth or the console assistant), not with an API key.",
    input: { name: z.string().trim().min(1).max(80).describe("The new name, 1 to 80 characters.") },
    hints: WRITE_IDEMPOTENT,
    run: async (a, actor) => {
      await team.renameWorkspace(ctx, actor.workspaceId, await team.personFor(ctx, actor), a.name);
      return { workspace: { id: actor.workspaceId, name: a.name } };
    },
  });

  // ───────────── Team ─────────────
  const member = z.string().min(1).max(254).describe("The person's email, or their member id (mem_…) from team_list.");
  const memberOut = (m: team.Member, youId?: string) => ({
    id: m.id,
    email: m.email,
    role: m.role,
    pending: !m.joinedAt,
    you: m.userId === youId,
    invited_by: m.invitedBy,
    joined_at: m.joinedAt?.toISOString() ?? null,
    created_at: m.createdAt.toISOString(),
  });
  t("team_list", {
    title: "List team members",
    description:
      "Everyone with access to this workspace's console: their email, role (owner, admin or member) and whether they've accepted (pending: true means invited but not signed in yet). " +
      "Owners and admins can change settings, keys, webhooks and the team; members can see everything but change nothing.",
    input: {},
    hints: READ,
    run: async (_a, actor) => ({ members: (await team.listMembers(ctx, actor.workspaceId)).map((m) => memberOut(m, actor.userId)) }),
  });
  t("team_invite", {
    title: "Invite a team member",
    description:
      "Invite someone to this workspace by email. They get an email and join when they sign in with that address. role: admin (can change everything) or member (read-only). " +
      "Ask the person for the exact email and role; never guess them. Owners and admins only, and only when connected as a person (OAuth or the console assistant), not with an API key. At most 50 people per team.",
    input: {
      email: z.string().min(3).max(254).describe("Email address to invite, exactly as the person gave it."),
      role: z.enum(["admin", "member"]).describe("admin: everything, including keys, webhooks and the team. member: sees everything, changes nothing."),
    },
    hints: WRITE,
    invoking: "Sending the invite…",
    invoked: "Invite sent",
    run: async (a, actor) => ({ member: memberOut(await team.inviteMember(ctx, actor.workspaceId, await team.personFor(ctx, actor), a), actor.userId) }),
  });
  t("team_resend_invite", {
    title: "Resend an invite",
    description: "Email a pending invite again, for someone who lost or never got it. Only for people who haven't joined yet; at most once every 10 minutes per person. Owners and admins only, connected as a person.",
    input: { member },
    hints: WRITE,
    run: async (a, actor) => {
      const by = await team.personFor(ctx, actor);
      const m = await team.findMember(ctx, actor.workspaceId, a.member);
      return { member: memberOut(await team.resendInvite(ctx, actor.workspaceId, by, m.id), actor.userId), resent: true };
    },
  });
  t("team_set_role", {
    title: "Change a member's role",
    description: "Make someone an admin or a member. The owner's role can't be changed, and ownership can't be transferred here. Owners and admins only, connected as a person.",
    input: { member, role: z.enum(["admin", "member"]) },
    hints: WRITE_IDEMPOTENT,
    run: async (a, actor) => {
      const by = await team.personFor(ctx, actor);
      const m = await team.findMember(ctx, actor.workspaceId, a.member);
      await team.setRole(ctx, actor.workspaceId, by, m.id, a.role);
      return { member: memberOut({ ...m, role: a.role }, actor.userId) };
    },
  });
  t("team_remove", {
    title: "Remove a team member",
    description:
      "Remove someone from the workspace, or cancel their pending invite. They're signed out of this workspace's console at once; API keys and connected apps keep working. " +
      "Owners and admins can remove anyone but the owner; anyone can remove themselves (leave). Connected as a person only.",
    input: { member, confirm },
    hints: DESTRUCTIVE,
    run: async (a, actor) => {
      const by = await team.personFor(ctx, actor);
      const m = await team.findMember(ctx, actor.workspaceId, a.member);
      await team.removeMember(ctx, actor.workspaceId, by, m.id);
      return { removed: { id: m.id, email: m.email }, left: m.email === by.email };
    },
  });

  // ───────────── Guided setup ─────────────
  t("setup_status", {
    title: "Setup checklist",
    description:
      "The setup checklist for this workspace, worked out from live data: each step, who does it (agent, human or Meta), whether it's done, and exactly what to do next. " +
      "Call it at the start of every setup conversation and after each step; follow `next`. Human steps include the words to tell them.",
    input: {},
    hints: READ,
    run: (_a, actor) => setup.setupStatus(ctx, actor.workspaceId),
  });
  t("setup_profile_set", {
    title: "Save setup answers",
    description:
      "Save what you learned from the human during setup: use cases, which number and its situation, country, business name, website, where contacts and consent come from, and their personal WhatsApp number for the test. Merges with earlier answers. Returns the updated checklist.",
    input: {
      use_cases: z.array(z.enum(setup.USE_CASES)).optional().describe("What WhatsApp is for. notifications = order/appointment/account updates."),
      number_situation: z
        .enum(setup.NUMBER_SITUATIONS)
        .optional()
        .describe("new_number: not on WhatsApp. on_business_app: on the WhatsApp Business app (→ coexistence). on_personal_app: on personal WhatsApp. on_other_provider: on another API provider."),
      country: z.string().max(60).optional().describe("Main country of their customers, e.g. 'IN', 'BR', 'US'."),
      business_name: z.string().max(120).optional(),
      website: z.string().max(200).optional(),
      industry: z.string().max(80).optional(),
      contacts_source: z.string().max(300).optional().describe("Where their customer list and marketing consent live, e.g. 'Shopify customers with accepts_marketing'."),
      test_wa_id: z.string().max(20).optional().describe("The human's own WhatsApp number, for the test message."),
    },
    hints: WRITE_IDEMPOTENT,
    run: (a, actor) => setup.setProfile(ctx, actor.workspaceId, access.actorLabel(actor), a),
  });
  t("setup_step_confirm", {
    title: "Confirm or skip a setup step",
    description:
      `Mark a setup step we can't see through the API as done or skipped, after the human confirms it (e.g. they added a payment method). 'reset' undoes it. Only these steps: ${setup.CONFIRMABLE.join(", ")}. Don't mark a step done the human hasn't confirmed.`,
    input: {
      step: z.enum(setup.CONFIRMABLE as [setup.StepId, ...setup.StepId[]]),
      status: z.enum(["done", "skipped", "reset"]),
      note: z.string().max(300).optional().describe("What the human said, e.g. 'added Visa in WhatsApp Manager'."),
    },
    hints: WRITE_IDEMPOTENT,
    run: (a, actor) => setup.confirmStep(ctx, actor.workspaceId, access.actorLabel(actor), a.step, a.status, a.note),
  });

  // ───────────── Onboarding ─────────────
  t("onboarding_start", {
    title: "Start WhatsApp onboarding",
    description:
      "Create a secure signup link for connecting a WhatsApp number. The HUMAN must open it and log into Facebook (Meta requires this). " +
      "mode=cloud_api: a number not currently on WhatsApp (or one they will move off the app). " +
      "mode=coexistence: keep using the WhatsApp Business app on the phone AND use the API on the same number (syncs contacts and up to 6 months of chats).",
    input: { mode: z.enum(["cloud_api", "coexistence"]) },
    scope: "whatsapp.manage",
    hints: WRITE,
    invoking: "Creating signup link…",
    invoked: "Signup link ready",
    run: (a, actor) => waba.startOnboarding(ctx, actor, { mode: a.mode }),
  });
  t("onboarding_status", {
    title: "Check onboarding status",
    description: "Status of an onboarding link: pending → in_progress → completed (or failed/cancelled/expired), with each step taken.",
    input: { onboarding_id: z.string() },
    hints: READ,
    run: (a, actor) => waba.getOnboarding(ctx, actor.workspaceId, a.onboarding_id),
  });

  // ───────────── WABAs & numbers ─────────────
  t("whatsapp_account_list", { title: "List WhatsApp Business Accounts", description: "Connected WABAs and their numbers.", input: {}, scope: "whatsapp.read", hints: READ, run: async (_a, actor) => ({ whatsappAccounts: await waba.listWabas(ctx, actor.workspaceId) }) });
  t("whatsapp_account_get", {
    title: "Get WABA details",
    description: "Live details from Meta: review status, business verification, currency, timezone.",
    input: { waba_id: wabaId },
    scope: "whatsapp.read",
    hints: { ...READ, openWorld: true },
    run: (a, actor) => waba.getWaba(ctx, actor.workspaceId, a.waba_id),
  });
  t("marketing_messages_status", {
    title: "Marketing Messages API status",
    description:
      "Whether this WABA sends marketing templates through Meta's Marketing Messages API (better delivery, click reporting) or Cloud API, with the next step. " +
      "Meta is retiring marketing on Cloud API (new WABAs from 2027-04-13, all WABAs from 2027-10-13), so every business that sends marketing should onboard.",
    input: { waba_id: wabaId },
    scope: "whatsapp.read",
    hints: { ...READ, openWorld: true },
    run: (a, actor) => mm.marketingStatus(ctx, actor.workspaceId, a.waba_id),
  });
  t("marketing_messages_onboard", {
    title: "Start Marketing Messages API onboarding",
    description:
      "Asks Meta to email the business's full-control admins the Marketing Messages API terms. The human must accept them in WhatsApp Manager; whatsapp_account.marketing_messages_onboarded fires when they do. " +
      "After that, marketing templates are routed through the Marketing Messages API automatically. Tell the human an email from Meta is coming before you call this.",
    input: { waba_id: wabaId },
    scope: "whatsapp.manage",
    hints: { ...WRITE_IDEMPOTENT, openWorld: true },
    run: (a, actor) => mm.requestOnboarding(ctx, actor, a.waba_id),
  });
  t("whatsapp_account_disconnect", {
    title: "Disconnect WABA",
    description: "Stop managing this WABA: unsubscribes our app and stops webhooks. Numbers stop working through this service. The customer can reconnect via onboarding_start.",
    input: { waba_id: wabaId, confirm },
    scope: "whatsapp.manage",
    hints: { ...DESTRUCTIVE, openWorld: true },
    run: (a, actor) => waba.disconnectWaba(ctx, actor, a.waba_id),
  });
  t("phone_list", {
    title: "List phone numbers",
    description: "All numbers in the workspace with mode (cloud_api/coexistence), status, quality rating and messaging limit. refresh=true pulls fresh data from Meta.",
    input: { refresh: z.boolean().optional() },
    scope: "whatsapp.read",
    hints: READ,
    run: async (a, actor) => ({ phone_numbers: await waba.listPhones(ctx, actor.workspaceId, { refresh: a.refresh }) }),
  });
  t("phone_get", {
    title: "Get phone number health",
    description: "Live status of one number from Meta: quality rating, messaging limit, throughput, display name review, verification.",
    input: { phone_number_id: z.string() },
    scope: "whatsapp.read",
    hints: { ...READ, openWorld: true },
    run: (a, actor) => waba.getPhone(ctx, actor.workspaceId, a.phone_number_id),
  });
  t("phone_request_code", {
    title: "Request verification code",
    description: "Send an SMS or voice verification code to the number. Only needed if onboarding reported the number is unverified.",
    input: { phone_number_id: z.string(), method: z.enum(["SMS", "VOICE"]).default("SMS"), language: z.string().default("en_US") },
    scope: "whatsapp.manage",
    hints: { ...WRITE, openWorld: true },
    run: (a, actor) => waba.requestCode(ctx, actor, a.phone_number_id, a.method, a.language),
  });
  t("phone_verify_code", {
    title: "Verify phone code",
    description: "Submit the code the human received.",
    input: { phone_number_id: z.string(), code: z.string().min(4).max(10) },
    scope: "whatsapp.manage",
    hints: WRITE,
    run: (a, actor) => waba.verifyCode(ctx, actor, a.phone_number_id, a.code),
  });
  t("phone_register", {
    title: "Register number on Cloud API",
    description: "Activate a verified Cloud API number and set its two-step verification PIN (generated and stored encrypted unless you pass one). Not for coexistence numbers.",
    input: { phone_number_id: z.string(), pin: z.string().regex(/^\d{6}$/).optional() },
    scope: "whatsapp.manage",
    hints: WRITE_IDEMPOTENT,
    run: (a, actor) => waba.registerPhone(ctx, actor, a.phone_number_id, a.pin),
  });
  t("phone_get_pin", {
    title: "Reveal two-step PIN",
    description: "Return the stored two-step verification PIN, e.g. when the human needs to re-register the number elsewhere. Audited.",
    input: { phone_number_id: z.string() },
    scope: "whatsapp.manage",
    hints: { ...READ, idempotent: true },
    run: (a, actor) => waba.revealPin(ctx, actor, a.phone_number_id),
  });
  t("phone_deregister", {
    title: "Deregister number",
    description: "Take the number off Cloud API. It stops sending and receiving through this service until registered again.",
    input: { phone_number_id: z.string(), confirm },
    scope: "whatsapp.manage",
    hints: { ...DESTRUCTIVE, openWorld: true },
    run: (a, actor) => waba.deregisterPhone(ctx, actor, a.phone_number_id),
  });
  t("profile_get", {
    title: "Get business profile",
    description: "The WhatsApp business profile customers see (about, description, address, email, websites, vertical, photo).",
    input: { phone_number_id: z.string() },
    scope: "whatsapp.read",
    hints: { ...READ, openWorld: true },
    run: (a, actor) => waba.getProfile(ctx, actor.workspaceId, a.phone_number_id),
  });
  t("profile_update", {
    title: "Update business profile",
    description: "Update the business profile. Not available for coexistence numbers (edit in the WhatsApp Business app instead).",
    input: {
      phone_number_id: z.string(),
      about: z.string().max(139).optional(),
      description: z.string().max(512).optional(),
      address: z.string().max(256).optional(),
      email: z.string().email().optional(),
      websites: z.array(z.string().url()).max(2).optional(),
      vertical: z
        .enum(["UNDEFINED", "OTHER", "AUTO", "BEAUTY", "APPAREL", "EDU", "ENTERTAIN", "EVENT_PLAN", "FINANCE", "GROCERY", "GOVT", "HOTEL", "HEALTH", "NONPROFIT", "PROF_SERVICES", "RETAIL", "TRAVEL", "RESTAURANT", "NOT_A_BIZ"])
        .optional(),
    },
    scope: "whatsapp.manage",
    hints: { ...WRITE_IDEMPOTENT, openWorld: true },
    run: ({ phone_number_id, ...profile }, actor) => waba.updateProfile(ctx, actor, phone_number_id, Object.fromEntries(Object.entries(profile).filter(([, v]) => v !== undefined))),
  });
  t("coex_sync", {
    title: "Sync WhatsApp Business app data",
    description: "Coexistence only: request contact and/or chat-history sync from the WhatsApp Business app. Meta allows each once, within 24h of onboarding (onboarding starts both automatically).",
    input: { phone_number_id: z.string(), what: z.array(z.enum(["contacts", "history"])).min(1).default(["contacts", "history"]) },
    scope: "whatsapp.manage",
    hints: WRITE_IDEMPOTENT,
    run: (a, actor) => waba.coexSync(ctx, actor, a.phone_number_id, a.what),
  });

  // ───────────── Templates ─────────────
  const templateSpec = {
    name: z.string().describe("lowercase_with_underscores"),
    language: z.string().describe("Locale, e.g. en_US"),
    category: z.enum(["MARKETING", "UTILITY", "AUTHENTICATION"]),
    parameter_format: z.enum(["named", "positional"]).optional().describe("Auto-detected from the body if omitted."),
    header: z
      .object({
        format: z.enum(["TEXT", "IMAGE", "VIDEO", "DOCUMENT", "LOCATION"]),
        text: z.string().optional(),
        example: z.string().optional(),
        media_handle: z.string().optional(),
      })
      .optional(),
    body: z.object({
      text: z.string().describe("Body with variables like {{1}} or {{first_name}}"),
      examples: z.union([z.array(z.string()), z.record(z.string(), z.string())]).optional().describe("One example per variable"),
    }),
    footer: z.object({ text: z.string() }).optional(),
    buttons: z.array(z.record(z.string(), z.any())).optional().describe("QUICK_REPLY {text} | URL {text,url,example?} | PHONE_NUMBER {text,phone_number} | COPY_CODE {example} | OTP {otp_type}"),
    components: z.array(z.any()).optional().describe("Advanced: raw Meta components (overrides header/body/footer/buttons)"),
    allow_category_change: z.boolean().optional(),
  };
  t("template_list", {
    title: "List templates",
    description: "Templates on a WABA with status (APPROVED, PENDING, REJECTED + reason, PAUSED), category, quality and components.",
    input: { waba_id: wabaId, status: z.string().optional(), name: z.string().optional(), limit: z.number().int().min(1).max(100).optional(), after: z.string().optional() },
    scope: "whatsapp.read",
    hints: { ...READ, openWorld: true },
    run: (a, actor) => tpl.listTemplates(ctx, actor.workspaceId, a.waba_id, a),
  });
  t("template_get", {
    title: "Get template",
    description: "One template's current status, rejection reason and components.",
    input: { waba_id: wabaId, template_id: z.string() },
    scope: "whatsapp.read",
    hints: { ...READ, openWorld: true },
    run: (a, actor) => tpl.getTemplate(ctx, actor.workspaceId, a.waba_id, a.template_id),
  });
  t("template_validate", {
    title: "Validate template",
    description: "Check a template against Meta's common rejection rules and preview the exact payload, without submitting. Use before template_create.",
    input: templateSpec,
    hints: READ,
    run: async (a) => tpl.validateTemplate(a as tpl.TemplateSpec),
  });
  t("template_create", {
    title: "Submit template for review",
    description: "Submit a new message template to Meta for approval. Validates first and refuses obvious rejections. Approval usually takes minutes (up to 24h); watch template.status_updated.",
    input: { waba_id: wabaId, ...templateSpec },
    scope: "templates.manage",
    hints: { ...WRITE, openWorld: true },
    invoking: "Submitting template…",
    invoked: "Template submitted",
    run: ({ waba_id, ...spec }, actor) => tpl.createTemplate(ctx, actor, waba_id, spec as tpl.TemplateSpec),
  });
  t("template_edit", {
    title: "Edit template",
    description: "Edit an APPROVED, REJECTED or PAUSED template (components replaced in full). Approved templates: 1 edit/24h, 10/30 days; category is locked.",
    input: {
      waba_id: wabaId,
      template_id: z.string(),
      category: z.enum(["MARKETING", "UTILITY", "AUTHENTICATION"]).optional(),
      header: templateSpec.header,
      body: templateSpec.body.optional(),
      footer: templateSpec.footer,
      buttons: templateSpec.buttons,
      components: templateSpec.components,
    },
    scope: "templates.manage",
    hints: { ...WRITE, openWorld: true },
    run: ({ waba_id, template_id, category, ...spec }, actor) =>
      tpl.editTemplate(ctx, actor, waba_id, template_id, { category, spec: spec.body || spec.components ? (spec as never) : undefined }),
  });
  t("template_delete", {
    title: "Delete template",
    description: "Delete a template by name (all languages) or one language via template_id. Approved names can't be reused for 30 days.",
    input: { waba_id: wabaId, name: z.string(), template_id: z.string().optional(), confirm },
    scope: "templates.manage",
    hints: { ...DESTRUCTIVE, openWorld: true },
    run: (a, actor) => tpl.deleteTemplate(ctx, actor, a.waba_id, { name: a.name, templateId: a.template_id }),
  });

  // ───────────── Messaging ─────────────
  t("message_send", {
    title: "Send WhatsApp message",
    description:
      "Send a message from one of your numbers. Free-form types (text, media, interactive, location) need an open 24h service window (customer messaged in the last 24h); otherwise send an APPROVED template. " +
      "Marketing templates need a recorded opt-in. Pass idempotency_key so retries never double-send.",
    input: {
      phone_number_id: phoneId,
      to: z.string().describe("Recipient: international phone number (e.g. +14155550123), or the WhatsApp user id from their message (user_id, e.g. US.13491208655302741918) for people who only share a username. Use user ids exactly as received."),
      message: z
        .record(z.string(), z.any())
        .describe(
          "One of: {type:'text', text} | {type:'template', template_name, language, body_params?: string[]|{name:value}, header_param?, button_url_params?} | " +
            "{type:'image'|'video'|'audio'|'document'|'sticker', media_id|link, caption?, filename?} | {type:'interactive', interactive} | {type:'location', latitude, longitude, name?, address?} | {type:'reaction', message_id, emoji}",
        ),
      reply_to: z.string().optional().describe("wamid of a message to reply to in-thread"),
      idempotency_key: z.string().max(200).optional(),
      override_suppression_reason: z
        .string()
        .max(300)
        .optional()
        .describe("Only when the human explicitly insists on messaging someone on the do-not-contact list, after you warned them. Their reason, in their words. Logged."),
      message_activity_sharing: z
        .boolean()
        .optional()
        .describe("Marketing templates sent through the Marketing Messages API only: let Meta use read/click activity to optimise delivery. Omit to use the WABA's default."),
    },
    scope: "messages.send",
    hints: { readOnly: false, destructive: true, idempotent: false, openWorld: true },
    invoking: "Sending…",
    invoked: "Sent",
    run: (a, actor) => {
      if (typeof a.message?.type !== "string") throw new AppError("invalid_message", "message.type is required.", "See the message_send input description for shapes.");
      return msg.sendMessage(ctx, actor, { ...a, message: a.message as msg.OutboundMessage });
    },
  });
  t("message_mark_read", {
    title: "Mark message read",
    description: "Mark an inbound message as read (blue ticks), optionally showing a typing indicator while you prepare a reply.",
    input: { phone_number_id: z.string(), wamid: z.string(), show_typing: z.boolean().optional() },
    scope: "messages.send",
    hints: { ...WRITE_IDEMPOTENT, openWorld: true },
    run: (a, actor) => msg.markRead(ctx, actor, a.phone_number_id, a.wamid, a.show_typing),
  });
  t("chat_list", {
    title: "List chats",
    description:
      "Conversations, most recent activity first: who, on which number, the last message, whether the 24-hour customer-service window is open (free-form replies allowed) and when they first contacted you. " +
      "query matches a name, username or part of a phone number. Page with before = the previous page's last last_activity_at.",
    input: {
      query: z.string().max(100).optional(),
      phone_number_id: z.string().optional().describe("Meta's phone number id, to list one number's chats"),
      before: z.string().optional().describe("ISO timestamp for paging"),
      limit: z.number().int().min(1).max(100).optional(),
    },
    scope: "whatsapp.read",
    hints: READ,
    run: async (a, actor) => {
      const pn = a.phone_number_id ? (await waba.phoneFor(ctx, actor.workspaceId, a.phone_number_id)).phone : undefined;
      const rows = await consoleData.chatsPage(ctx, actor.workspaceId, { q: a.query, phoneNumberId: pn?.id, before: a.before, limit: a.limit ?? 50 });
      return { chats: rows.map((r) => consoleData.chatOut(r, ctx.now())) };
    },
  });
  t("notice_post", {
    title: "Ask a person to look at something",
    description:
      "Put a notice at the top of the workspace's Home page in the waba.cloud console, for something only a person can decide or do: " +
      "a payment method or business verification in Meta, a customer complaint that needs a human, a template rejected twice, a webhook you can't fix. " +
      "Not for routine updates. prompt is what their AI (the console assistant or their own) is asked when they open the notice, so make it a clear instruction. " +
      "Posting again with the same dedupe_key while it's open updates that notice.",
    input: {
      severity: z.enum(["urgent", "warning", "info"]).optional().describe("urgent: sending is blocked or money/customers are at risk. Default warning."),
      title: z.string().min(3).max(120).describe("One line, e.g. 'Add a payment method so templates can be sent'"),
      body: z.string().max(1000).optional().describe("What happened and what the person needs to do, in 1-3 sentences."),
      prompt: z.string().max(1000).optional().describe("The instruction for the AI that opens it, e.g. 'Template order_update was rejected twice for promotional wording. Show me the reason and draft a utility version.'"),
      phone_number_id: z.string().optional().describe("Meta's phone number id, if it's about one number"),
      dedupe_key: z.string().max(100).optional(),
    },
    scope: "whatsapp.read",
    hints: WRITE,
    run: (a, actor) => notices.postFromAgent(ctx, actor, a),
  });
  t("notice_list", {
    title: "List notices",
    description: "Notices on the workspace's Home page that need a person: open ones by default (most urgent first), or closed ones to see what was resolved and how.",
    input: { status: z.enum(["open", "closed", "all"]).optional(), limit: z.number().int().min(1).max(100).optional() },
    scope: "whatsapp.read",
    hints: READ,
    run: async (a, actor) => ({ notices: await notices.listNotices(ctx, actor.workspaceId, a) }),
  });
  t("notice_resolve", {
    title: "Resolve a notice",
    description: "Close a notice once what it asked for is done, with a short note on what was done. Only when it's really fixed; otherwise leave it for the person.",
    input: { notice_id: z.string(), note: z.string().max(300).optional() },
    scope: "whatsapp.read",
    hints: WRITE_IDEMPOTENT,
    run: async (a, actor) => {
      const n = await notices.closeNotice(ctx, actor.workspaceId, a.notice_id, access.actorLabel(actor), "resolved", a.note);
      return { notice_id: n.id, status: n.status };
    },
  });
  t("message_list", {
    title: "List messages",
    description: "Recent messages (inbound, outbound and coexistence echoes), newest first. Filter by number and/or contact.",
    input: { phone_number_id: z.string().optional(), wa_id: z.string().optional(), before: z.string().optional().describe("ISO timestamp for paging"), limit: z.number().int().min(1).max(100).optional() },
    scope: "whatsapp.read",
    hints: READ,
    run: async (a, actor) => ({ messages: await msg.listMessages(ctx, actor.workspaceId, { phoneNumberId: a.phone_number_id, waId: a.wa_id, before: a.before, limit: a.limit }) }),
  });
  t("message_get", {
    title: "Get message",
    description: "One message by our id or Meta wamid, with delivery status, errors and pricing.",
    input: { id: z.string() },
    scope: "whatsapp.read",
    hints: READ,
    run: (a, actor) => msg.getMessage(ctx, actor.workspaceId, a.id),
  });
  t("contact_get", {
    title: "Get contact & service window",
    description: "Whether the 24h service window is open for a contact (what you're allowed to send), opt-in status, and profile name.",
    input: { wa_id: z.string(), phone_number_id: phoneId },
    scope: "whatsapp.read",
    hints: READ,
    run: (a, actor) => msg.contactInfo(ctx, actor.workspaceId, a.phone_number_id, a.wa_id),
  });
  t("contact_record_opt_in", {
    title: "Record marketing opt-in/out",
    description: "Record that a person agreed (or withdrew agreement) to receive WhatsApp marketing from this business. Only record consent that actually happened; include where it came from.",
    input: {
      wa_id: z.string(),
      phone_number_id: phoneId,
      source: z.string().min(3).describe("Where consent was collected, e.g. 'checkout checkbox 2026-11-30', 'replied YES to SMS'"),
      opted_in: z.boolean().default(true),
    },
    scope: "messages.send",
    hints: WRITE_IDEMPOTENT,
    run: (a, actor) => msg.recordOptIn(ctx, actor, a),
  });
  t("contact_import_opt_ins", {
    title: "Import marketing opt-ins",
    description:
      "Record marketing consent collected elsewhere (checkout checkbox, signup form, SMS keyword) for up to 1000 people per call. Each needs the source of consent; include opted_in_at when known. " +
      "People on the do-not-contact list are skipped and listed. Only import people who actually agreed to WhatsApp marketing from this business.",
    input: {
      contacts: z
        .array(z.object({ wa_id: z.string(), source: z.string().min(3).max(200), opted_in_at: z.string().optional().describe("ISO date consent was given") }))
        .min(1)
        .max(compliance.MAX_BATCH),
    },
    scope: "messages.send",
    hints: WRITE_IDEMPOTENT,
    run: (a, actor) => compliance.importOptIns(ctx, actor, a.contacts),
  });
  t("suppression_add", {
    title: "Add to do-not-contact list",
    description:
      "Add people to the workspace's do-not-contact list (all numbers), up to 1000 per call. scope=marketing blocks marketing templates; scope=all blocks everything the business starts (replies within 24h of their message stay allowed). " +
      "Use for imported unsubscribe lists, complaints, people who asked in conversation, or the business's own do-not-contact list. STOP replies are added automatically.",
    input: {
      wa_ids: z.array(z.string()).min(1).max(compliance.MAX_BATCH),
      scope: z.enum(["marketing", "all"]).default("all"),
      reason: z.enum(["opted_out", "blocked", "complaint", "imported", "manual"]).describe("opted_out: they asked to stop. complaint: they complained. imported: from the business's own list. manual: other."),
      source: z.string().min(3).max(200).describe("Where this came from, e.g. 'Mailchimp unsubscribes 2026-11', 'asked in chat 2026-12-01'."),
    },
    scope: "messages.send",
    hints: WRITE_IDEMPOTENT,
    run: (a, actor) => compliance.addSuppressions(ctx, actor.workspaceId, access.actorLabel(actor), a),
  });
  t("suppression_remove", {
    title: "Remove from do-not-contact list",
    description: "Take someone off the do-not-contact list. Only when they asked to hear from the business again (or were added by mistake); say why. Logged.",
    input: { wa_id: z.string(), reason: z.string().min(3).max(300).describe("Why, e.g. 'customer re-subscribed on website 2026-12-02'.") },
    scope: "messages.send",
    hints: { readOnly: false, destructive: false, idempotent: false, openWorld: false },
    run: (a, actor) => compliance.liftSuppression(ctx, actor.workspaceId, access.actorLabel(actor), a.wa_id, a.reason),
  });
  t("suppression_list", {
    title: "List do-not-contact list",
    description: "The workspace's do-not-contact list, newest first, with why and since when each person is on it. Filter by reason or look up one number. Page with before=next_before.",
    input: {
      wa_id: z.string().optional(),
      reason: z.enum(compliance.REASONS as [compliance.SuppressionReason, ...compliance.SuppressionReason[]]).optional(),
      include_removed: z.boolean().optional(),
      before: z.string().optional(),
      limit: z.number().int().min(1).max(1000).optional(),
    },
    scope: "whatsapp.read",
    hints: READ,
    run: async (a, actor) => ({
      ...(await compliance.listSuppressions(ctx, actor.workspaceId, { ...a, include_lifted: a.include_removed })),
      counts: await compliance.suppressionCounts(ctx, actor.workspaceId),
    }),
  });
  t("contact_erase", {
    title: "Erase a contact (forget me)",
    description:
      "For a person's deletion request: redacts their message content, events and logged request bodies, deletes their contact records, and adds them to the do-not-contact list (all) so they're never messaged again. Cannot be undone. Copies already sent to webhooks are not affected.",
    input: { wa_id: z.string(), confirm },
    scope: "messages.send",
    hints: DESTRUCTIVE,
    run: (a, actor) => compliance.eraseContact(ctx, actor, a.wa_id),
  });
  // ───────────── Quality ─────────────
  t("quality_report", {
    title: "Quality report",
    description:
      "How messages are landing and whether a number is at risk: early warnings (with what to do), each number's rating, limit and daily trend, and per-template sent/delivered/read/replied/opted-out rates. " +
      "Check it before and after a big send, and whenever a quality.warning event arrives.",
    input: { phone_number_id: z.string().optional(), days: z.number().int().min(1).max(30).optional().describe("Window, default 7") },
    scope: "whatsapp.read",
    hints: READ,
    run: (a, actor) => quality.qualityReport(ctx, actor.workspaceId, a),
  });

  // ───────────── Broadcasts ─────────────
  const recipient = z.object({
    wa_id: z.string().describe("International number (e.g. +919876543210) or WhatsApp user id (e.g. IN.1234…)"),
    body_params: z.union([z.array(z.string()), z.record(z.string(), z.string())]).optional().describe("This person's template variables"),
    header_param: z.any().optional(),
    button_url_params: z.record(z.string(), z.string()).optional().describe("URL button suffixes by button index, e.g. {\"0\": \"order/123\"}"),
  });
  t("broadcast_create", {
    title: "Create broadcast (draft)",
    description:
      "Draft a broadcast: one APPROVED template to many people, sent by the server. It sends a test batch first (default 5% of the list, 20-100 people, for lists of 100 or more), waits to see how it lands, then ramps up within the account's limits. It pauses itself if failures or opt-outs spike. " +
      "The do-not-contact list, opt-in rule and daily limits apply to each person. Returns a preflight (who will be skipped, how many days it takes). Nothing is sent until broadcast_start. You decide who gets it; only include people who expect to hear from this business.",
    input: {
      name: z.string().min(1).max(120).describe("Label for the human, e.g. 'Diwali offer – repeat buyers'"),
      template_name: z.string(),
      language: z.string().describe("Template language code, e.g. en_US"),
      phone_number_id: phoneId,
      recipients: z.array(recipient).max(bc.MAX_RECIPIENTS_PER_CALL).optional().describe("Up to 5000 here; add more with broadcast_add_recipients"),
      test_size: z.number().int().min(0).max(1000).optional().describe("People in the test batch; 0 = no test. Default: 5% (20-100) for lists of 100+."),
      test_wait_minutes: z.number().int().min(1).max(1440).optional().describe("How long to watch the test batch before continuing. Default 15."),
      approve_after_test: z.boolean().optional().describe("Stop after the test until broadcast_resume (show the human the test results first)."),
      rules: z
        .object({ max_failure_rate: z.number().min(0.01).max(0.5).optional(), max_opt_out_rate: z.number().min(0.005).max(0.2).optional(), min_sample: z.number().int().min(10).max(1000).optional() })
        .optional()
        .describe("When to pause automatically. Defaults: 15% failures, 3% opt-outs, judged after 30 sends."),
    },
    scope: "messages.send",
    hints: WRITE,
    run: (a, actor) => bc.createBroadcast(ctx, actor, a),
  });
  t("broadcast_add_recipients", {
    title: "Add broadcast recipients",
    description: "Add up to 5000 people per call to a draft or scheduled broadcast (100,000 max). Duplicates are ignored. Returns counts of added, duplicate and invalid numbers.",
    input: { broadcast_id: z.string(), recipients: z.array(recipient).min(1).max(bc.MAX_RECIPIENTS_PER_CALL) },
    scope: "messages.send",
    hints: WRITE_IDEMPOTENT,
    run: (a, actor) => bc.addRecipients(ctx, actor, a.broadcast_id, a.recipients),
  });
  t("broadcast_start", {
    title: "Start broadcast",
    description: "Start a draft broadcast now, or at scheduled_at. Show the human the preflight (who gets it, who's skipped, how long it takes, and that Meta bills them) and get a yes first.",
    input: { broadcast_id: z.string(), scheduled_at: z.string().optional().describe("ISO date-time to start later") },
    scope: "messages.send",
    hints: { readOnly: false, destructive: true, idempotent: false, openWorld: true },
    run: (a, actor) => bc.startBroadcast(ctx, actor, a.broadcast_id, a),
  });
  t("broadcast_get", {
    title: "Get broadcast",
    description: "Status, progress and results of a broadcast: sent, delivered, read, failed, skipped, replied, opted out, the rates, and the test batch results. If it's paused, pause_reason says why.",
    input: { broadcast_id: z.string() },
    scope: "whatsapp.read",
    hints: READ,
    run: (a, actor) => bc.getBroadcast(ctx, actor.workspaceId, a.broadcast_id),
  });
  t("broadcast_list", {
    title: "List broadcasts",
    description: "This workspace's broadcasts, newest first, with progress.",
    input: { status: z.enum(["draft", "scheduled", "testing", "awaiting_approval", "running", "paused", "completed", "cancelled"]).optional(), limit: z.number().int().min(1).max(100).optional() },
    scope: "whatsapp.read",
    hints: READ,
    run: async (a, actor) => ({ broadcasts: await bc.listBroadcasts(ctx, actor.workspaceId, a) }),
  });
  t("broadcast_recipients", {
    title: "List broadcast recipients",
    description: "Per-person results of a broadcast. Filter status=failed or skipped to see why (reason/detail). Page with after=next_after.",
    input: {
      broadcast_id: z.string(),
      status: z.enum(["pending", "sending", "sent", "delivered", "read", "failed", "skipped"]).optional(),
      after: z.number().int().optional(),
      limit: z.number().int().min(1).max(1000).optional(),
    },
    scope: "whatsapp.read",
    hints: READ,
    run: (a, actor) => bc.listRecipients(ctx, actor.workspaceId, a.broadcast_id, a),
  });
  t("broadcast_pause", {
    title: "Pause broadcast",
    description: "Pause a running, testing or scheduled broadcast. Nothing more is sent until broadcast_resume.",
    input: { broadcast_id: z.string(), reason: z.string().max(300).optional() },
    scope: "messages.send",
    hints: WRITE_IDEMPOTENT,
    run: (a, actor) => bc.pauseBroadcast(ctx, actor.workspaceId, access.actorLabel(actor), a.broadcast_id, a.reason),
  });
  t("broadcast_resume", {
    title: "Resume broadcast",
    description: "Resume a paused broadcast, or continue one awaiting approval after its test batch. If it paused itself, tell the human the reason and get a yes first. Resumes at half the previous rate.",
    input: { broadcast_id: z.string() },
    scope: "messages.send",
    hints: { readOnly: false, destructive: true, idempotent: false, openWorld: true },
    run: (a, actor) => bc.resumeBroadcast(ctx, actor.workspaceId, access.actorLabel(actor), a.broadcast_id),
  });
  t("broadcast_cancel", {
    title: "Cancel broadcast",
    description: "Stop a broadcast for good. People not yet messaged are skipped. Cannot be undone.",
    input: { broadcast_id: z.string(), confirm },
    scope: "messages.send",
    hints: DESTRUCTIVE,
    run: (a, actor) => bc.cancelBroadcast(ctx, actor.workspaceId, access.actorLabel(actor), a.broadcast_id),
  });
  t("media_upload", {
    title: "Upload media",
    description: "Upload an image, video, audio or document from a public URL to WhatsApp, returning a media_id for message_send.",
    input: { url: z.string().url(), filename: z.string().optional(), phone_number_id: phoneId },
    scope: "messages.send",
    hints: { ...WRITE, openWorld: true },
    run: (a, actor) => msg.uploadMediaFromUrl(ctx, actor, a),
  });
  t("media_get", {
    title: "Get media info",
    description: "Metadata and an authenticated download URL for media received in a message.",
    input: { media_id: z.string(), phone_number_id: phoneId },
    scope: "whatsapp.read",
    hints: { ...READ, openWorld: true },
    run: (a, actor) => msg.getMediaInfo(ctx, actor, a.phone_number_id, a.media_id),
  });

  // ───────────── Events ─────────────
  t("events_poll", {
    title: "Poll events",
    description:
      "Read new events (inbound messages, delivery statuses, template reviews, quality changes, onboarding results) after a cursor. " +
      "Store next_cursor and pass it as `after` next time. Omit `after` to start from the beginning.",
    input: {
      after: z.string().optional(),
      types: z.array(z.string()).optional().describe("Filter, e.g. ['message.received'] or ['message.*']"),
      phone_number_id: z.string().optional(),
      limit: z.number().int().min(1).max(200).optional(),
    },
    scope: "whatsapp.read",
    hints: READ,
    run: (a, actor) => events.pollEvents(ctx, actor.workspaceId, { after: a.after, types: a.types, phoneNumberId: a.phone_number_id, limit: a.limit }),
  });
  t("event_get", {
    title: "Get event",
    description: "One stored event by id.",
    input: { event_id: z.string() },
    scope: "whatsapp.read",
    hints: READ,
    run: async (a, actor) => {
      const e = await events.getEvent(ctx, actor.workspaceId, a.event_id);
      if (!e) throw new AppError("not_found", `Event ${a.event_id} not found`, undefined, 404);
      return e;
    },
  });

  // ───────────── Webhooks ─────────────
  t("webhook_event_types", {
    title: "List webhook event types",
    description: "The catalog of event types you can subscribe a webhook to (wildcards like message.* work).",
    input: {},
    hints: READ,
    run: async () => ({ event_types: Object.entries(events.EVENT_TYPES).map(([type, description]) => ({ type, description })) }),
  });
  t("webhook_create", {
    title: "Create webhook endpoint",
    description:
      "Register an HTTPS URL to receive events. Every event is stored and delivered with retries (≈3 days of backoff) and can be replayed. " +
      "Payloads are signed per the Standard Webhooks spec (headers webhook-id, webhook-timestamp, webhook-signature). The signing secret is returned once.",
    input: {
      url: z.string().url(),
      event_types: z.array(z.string()).optional().describe("Default: all events"),
      phone_number_ids: z.array(z.string()).optional().describe("Default: all numbers"),
      description: z.string().max(200).optional(),
    },
    scope: "webhooks.manage",
    hints: WRITE,
    run: async (a, actor) => {
      const r = await hooks.createEndpoint(ctx, actor.workspaceId, { url: a.url, eventTypes: a.event_types, phoneNumberIds: a.phone_number_ids, description: a.description });
      await access.audit(ctx, actor.workspaceId, access.actorLabel(actor), "webhook.created", r.id, { url: a.url });
      return { ...r, next: "Store `secret` securely, then call webhook_test to confirm the endpoint works." };
    },
  });
  t("webhook_list", { title: "List webhook endpoints", description: "Endpoints with status and failure counters.", input: {}, scope: "webhooks.manage", hints: READ, run: async (_a, actor) => ({ endpoints: await hooks.listEndpoints(ctx, actor.workspaceId) }) });
  t("webhook_get", {
    title: "Get webhook endpoint",
    description: "Endpoint config plus delivery counts for the last 7 days.",
    input: { endpoint_id: z.string() },
    scope: "webhooks.manage",
    hints: READ,
    run: (a, actor) => hooks.getEndpoint(ctx, actor.workspaceId, a.endpoint_id),
  });
  t("webhook_update", {
    title: "Update webhook endpoint",
    description: "Change URL, event filter or description; pause (events queue up, nothing is lost) or resume (status=active, also re-enables an auto-disabled endpoint).",
    input: {
      endpoint_id: z.string(),
      url: z.string().url().optional(),
      event_types: z.array(z.string()).optional(),
      phone_number_ids: z.array(z.string()).optional(),
      description: z.string().max(200).optional(),
      status: z.enum(["active", "paused"]).optional(),
    },
    scope: "webhooks.manage",
    hints: WRITE_IDEMPOTENT,
    run: (a, actor) =>
      hooks.updateEndpoint(ctx, actor.workspaceId, a.endpoint_id, { url: a.url, eventTypes: a.event_types, phoneNumberIds: a.phone_number_ids, description: a.description, status: a.status }),
  });
  t("webhook_delete", {
    title: "Delete webhook endpoint",
    description: "Delete the endpoint and cancel its pending deliveries. Stored events remain available via events_poll.",
    input: { endpoint_id: z.string(), confirm },
    scope: "webhooks.manage",
    hints: DESTRUCTIVE,
    run: (a, actor) => hooks.deleteEndpoint(ctx, actor.workspaceId, a.endpoint_id),
  });
  t("webhook_rotate_secret", {
    title: "Rotate webhook secret",
    description: "Issue a new signing secret. For 24h every delivery carries signatures from both old and new secrets so the receiver can switch without downtime.",
    input: { endpoint_id: z.string() },
    scope: "webhooks.manage",
    hints: WRITE,
    run: (a, actor) => hooks.rotateSecret(ctx, actor.workspaceId, a.endpoint_id),
  });
  t("webhook_test", {
    title: "Send test webhook",
    description: "Deliver a webhook.test event to the endpoint right now and report the HTTP result.",
    input: { endpoint_id: z.string() },
    scope: "webhooks.manage",
    hints: { ...WRITE, openWorld: true },
    run: (a, actor) => hooks.testEndpoint(ctx, actor.workspaceId, a.endpoint_id),
  });
  t("webhook_deliveries", {
    title: "List webhook deliveries",
    description: "Delivery log: which events were delivered, pending retry, or failed, with last HTTP status/error.",
    input: {
      endpoint_id: z.string().optional(),
      status: z.enum(["pending", "succeeded", "failed", "cancelled"]).optional(),
      event_id: z.string().optional(),
      limit: z.number().int().min(1).max(200).optional(),
    },
    scope: "webhooks.manage",
    hints: READ,
    run: async (a, actor) => ({ deliveries: await hooks.listDeliveries(ctx, actor.workspaceId, { endpointId: a.endpoint_id, status: a.status, eventId: a.event_id, limit: a.limit }) }),
  });
  t("webhook_delivery_attempts", {
    title: "Inspect delivery attempts",
    description: "Every attempt for one delivery: status code, latency, error and the start of the receiver's response.",
    input: { delivery_id: z.string() },
    scope: "webhooks.manage",
    hints: READ,
    run: async (a, actor) => ({ attempts: await hooks.getDeliveryAttempts(ctx, actor.workspaceId, a.delivery_id) }),
  });
  t("webhook_replay", {
    title: "Replay webhook events",
    description: "Re-deliver stored events to an endpoint: specific event_ids, or (default) everything that failed in a time window (default: last 3 days). Set only_failed=false to resend all matching events.",
    input: {
      endpoint_id: z.string(),
      event_ids: z.array(z.string()).optional(),
      since: z.string().optional().describe("ISO timestamp"),
      until: z.string().optional().describe("ISO timestamp"),
      only_failed: z.boolean().optional(),
    },
    scope: "webhooks.manage",
    hints: WRITE,
    run: (a, actor) => hooks.replay(ctx, actor.workspaceId, { endpointId: a.endpoint_id, eventIds: a.event_ids, since: a.since, until: a.until, onlyFailed: a.only_failed }),
  });
}

/** Tool definitions by name, in display order. Definitions don't touch ctx until run. */
export function toolCatalog(ctx: Ctx) {
  const out = new Map<string, ToolDef<any>>();
  registerTools(ctx, (name, def) => void out.set(name, def));
  return out;
}
