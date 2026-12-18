/**
 * The console's JSON API, for the Next.js app (apps/web): session cookie auth, admin-only settings,
 * every change audited as `web:<email>`.
 *
 * Mutations (POST/PATCH/DELETE) need `content-type: application/json` and, when an Origin is sent, an
 * Origin whose host matches x-forwarded-host (the Next app proxies these calls) or else Host. Browsers
 * can't send a cross-site JSON request without a CORS preflight, which this API never answers, so that
 * stands in for the form CSRF token.
 */
import { and, desc, eq } from "drizzle-orm";
import express, { type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { mcpUrl, siteOrigin } from "../config.js";
import type { Ctx } from "../context.js";
import * as access from "../core/access.js";
import * as bc from "../core/broadcasts.js";
import * as compliance from "../core/compliance.js";
import * as data from "../core/console.js";
import { EVENT_TYPES } from "../core/events.js";
import * as quality from "../core/quality.js";
import * as requestlog from "../core/requestlog.js";
import { ownerEmail, safetySummary } from "../core/safety.js";
import * as sessions from "../core/sessions.js";
import * as setup from "../core/setup.js";
import * as team from "../core/team.js";
import * as tpl from "../core/templates.js";
import { cancelOnboardingByToken, completeOnboarding, getOnboarding, listWabas, numberAllowance, registerPhone, sessionByToken, startOnboarding } from "../core/waba.js";
import { actorFor } from "../core/agent.js";
import * as notices from "../core/notices.js";
import * as webhooks from "../core/webhooks.js";
import { schema } from "../db/client.js";
import { AppError } from "../lib/errors.js";
import { toolCatalog } from "../mcp/server.js";

const COOKIE = sessions.SESSION_COOKIE;
const PAGE = 50;

type User = sessions.WebUser;
const userOf = (res: Response) => res.locals.user as User;
const canManage = (role: team.Role) => role === "owner" || role === "admin";
const adminOnly = (u: User) => {
  if (!canManage(u.role)) throw new AppError("forbidden", "Only owners and admins can do that.", undefined, 403);
};
const actorOf = (u: User) => `web:${u.email}`;

export function cookies(req: Request): Record<string, string> {
  const out: Record<string, string> = {};
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) {
      try {
        out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
      } catch {
        /* ignore malformed */
      }
    }
  }
  return out;
}

/** The host the browser talked to: the first x-forwarded-host when a proxy (the Next app) sent one, else Host. */
export function requestHost(req: Request) {
  const fwd = req.get("x-forwarded-host")?.split(",")[0]?.trim();
  return fwd || req.get("host") || "";
}

/** True unless an Origin header names a different host than the one the browser asked for. */
export function sameOrigin(req: Request) {
  const o = req.get("origin");
  if (!o) return true;
  try {
    return new URL(o).host === requestHost(req);
  } catch {
    return false;
  }
}

const isJson = (req: Request) => (req.get("content-type") ?? "").split(";")[0]!.trim().toLowerCase() === "application/json";

/** Session cookie auth plus the JSON + same-origin rule for mutations. Sets res.locals.user. Shared with the assistant (console-agent.ts). */
export function consoleSession(ctx: Ctx) {
  return async (req: Request, res: Response, next: NextFunction) => {
    const user = await sessions.userFromToken(ctx, cookies(req)[COOKIE]);
    if (!user) return void res.status(401).json({ error: { code: "unauthenticated", message: "You're signed out. Sign in again." } });
    res.locals.user = user;
    if (req.method !== "GET" && req.method !== "HEAD") {
      if (!isJson(req)) return void res.status(403).json({ error: { code: "forbidden", message: "Send JSON (content-type: application/json)." } });
      if (!sameOrigin(req)) return void res.status(403).json({ error: { code: "forbidden", message: "Cross-site request." } });
    }
    next();
  };
}

// ─────────────────────────── shapes ───────────────────────────

const iso = (d: Date | null | undefined) => (d ? d.toISOString() : null);
const fmtAddress = (a: string) => (/^\d+$/.test(a) ? "+" + a : a);
const hostOf = (u: string) => {
  try {
    return new URL(u).host;
  } catch {
    return u;
  }
};

const errorTitle = (e: Record<string, unknown> | null) => {
  if (!e) return null;
  const x = e as { message?: string; errors?: { title?: string }[] };
  return String(x.errors?.[0]?.title ?? x.message ?? "Failed").slice(0, 200);
};

type Overview = Awaited<ReturnType<typeof data.numbersOverview>>[number];
const numberOut = (n: Overview) => ({
  id: n.id,
  phone_number_id: n.metaPhoneNumberId,
  display_phone_number: n.displayPhoneNumber,
  verified_name: n.verifiedName,
  mode: n.mode,
  status: n.status,
  meta_status: n.metaStatus,
  quality_rating: n.metaQualityRating,
  messaging_limit: n.metaMessagingLimit,
  name_status: n.metaNameStatus,
  marketing_paused_reason: n.marketingPausedReason,
  /** Cloud API numbers we hold the two-step PIN for. False means it still needs registering (often: enter the PIN it already has). */
  registered: n.mode === "coexistence" || !!n.pinSealed,
  waba: n.waba ? { id: n.waba.metaWabaId, name: n.waba.name } : null,
  sent_24h: n.sent24h,
  received_24h: n.received24h,
  failed_24h: n.failed24h,
  last_message_at: iso(n.lastMessageAt),
  created_at: iso(n.createdAt),
  updated_at: iso(n.updatedAt),
});

type Msg = typeof schema.messages.$inferSelect;
const messageOut = (m: Msg) => ({
  id: m.id,
  number_id: m.phoneNumberId,
  direction: m.direction,
  contact: fmtAddress(m.address),
  address: m.address,
  type: m.type,
  status: m.status,
  preview: data.preview(m.payload, m.type),
  error_title: m.status === "failed" ? errorTitle(m.error) : null,
  wamid: m.wamid,
  business_initiated: m.businessInitiated,
  pricing_category: m.pricingCategory,
  broadcast_id: m.broadcastId,
  created_at: iso(m.createdAt),
  sent_at: iso(m.sentAt),
  delivered_at: iso(m.deliveredAt),
  read_at: iso(m.readAt),
  failed_at: iso(m.failedAt),
});

type Endpoint = typeof schema.webhookEndpoints.$inferSelect;
const endpointHealth = (e: Endpoint) =>
  e.status === "disabled" ? "disabled" : e.status === "paused" ? "paused" : e.consecutiveFailures > 0 ? "failing" : "healthy";
const endpointOut = (e: Endpoint) => ({
  id: e.id,
  url: e.url,
  host: hostOf(e.url),
  description: e.description,
  event_types: e.eventTypes,
  status: e.status,
  health: endpointHealth(e),
  consecutive_failures: e.consecutiveFailures,
  disabled_reason: e.disabledReason,
  last_success_at: iso(e.lastSuccessAt),
  created_at: iso(e.createdAt),
});

const restrictionsOut = (r: Record<string, { reason: string; until: string | null; by: string; at: string } | undefined>) =>
  Object.entries(r ?? {})
    .filter(([, v]) => v)
    .map(([scope, v]) => ({ scope, reason: v!.reason, until: v!.until, at: v!.at }));

function actorLabel(actor: string, labels: Map<string, string>) {
  if (actor === "system") return "waba.cloud";
  const [via, id = ""] = actor.split(/:(.*)/s);
  if (via === "web") return id;
  if (via === "console_agent") return `${id} (assistant)`;
  if (via === "operator" || via === "admin") return "waba.cloud support";
  return labels.get(id) ?? (via === "api_key" ? "API key" : via === "oauth" ? "AI app" : actor);
}

function device(ua: string | null) {
  if (!ua) return "Unknown device";
  const b = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
  const os = /iPhone|iPad/.test(ua)
    ? "iOS"
    : /Android/.test(ua)
      ? "Android"
      : /Mac OS X/.test(ua)
        ? "macOS"
        : /Windows/.test(ua)
          ? "Windows"
          : /Linux/.test(ua)
            ? "Linux"
            : "";
  return os ? `${b} on ${os}` : b;
}

/**
 * Home's right column: what to do next, as cards. Each opens the console assistant with `prompt`.
 * `urgent` is something wrong, `next` is the next setup step, `idea` is something worth trying.
 * Worked out fresh on every load, so it only ever shows what matters now.
 */
interface Suggestion {
  kind: "urgent" | "next" | "idea";
  title: string;
  detail: string;
  prompt: string;
}
const WHO_DOES = { agent: "The assistant can do this with you.", human: "This one needs you.", meta: "Waiting on Meta." } as const;
/**
 * What's wrong right now, worked out on every load, shown with the stored notices on Home. They go away by
 * themselves once fixed, so there's nothing to dismiss.
 */
function systemNotices(nums: Overview[], failing: Endpoint[], restricted: boolean): (notices.NoticeOut & { live: true })[] {
  return urgent(nums, failing, restricted).map((s, i) => ({
      id: `live_${i}`,
      severity: "urgent" as const,
      title: s.title,
      body: s.detail,
      prompt: s.prompt,
      posted_by: "waba.cloud",
      number: null,
      status: "open" as const,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
      resolved_at: null,
      resolution: null,
      live: true as const,
    }));
}

function urgent(nums: Overview[], failing: Endpoint[], restricted: boolean): Suggestion[] {
  const out: Suggestion[] = [];
  if (restricted)
    out.push({
      kind: "urgent",
      title: "Your account is restricted",
      detail: "Meta limited what this account can do.",
      prompt: "Why is my waba.cloud account restricted, and what should I change?",
    });
  for (const e of failing.slice(0, 1))
    out.push({
      kind: "urgent",
      title: `Webhook ${hostOf(e.url)} ${e.status === "disabled" ? "was turned off" : "is failing"}`,
      detail: e.consecutiveFailures === 1 ? "The last delivery failed." : `${e.consecutiveFailures} failed deliveries in a row.`,
      prompt: `My webhook to ${hostOf(e.url)} is failing. Look at the recent deliveries and tell me why.`,
    });
  for (const n of nums.filter((x) => x.metaQualityRating === "RED" || x.metaQualityRating === "YELLOW" || x.marketingPausedReason).slice(0, 1))
    out.push({
      kind: "urgent",
      title: `${n.displayPhoneNumber ?? "A number"}: quality is ${n.metaQualityRating === "RED" ? "low" : "medium"}`,
      detail: "Find out what caused it and how to recover.",
      prompt: `The quality of ${n.displayPhoneNumber ?? "my number"} dropped. What caused it and how do I recover?`,
    });
  return out;
}

function suggest(nums: Overview[], failing: Endpoint[], restricted: boolean, st: setup.SetupStatus): Suggestion[] {
  const out = urgent(nums, failing, restricted);
  if (!st.complete && st.next)
    out.push({
      kind: "next",
      title: st.next.title,
      detail: WHO_DOES[st.next.who as keyof typeof WHO_DOES] ?? "",
      prompt: `Continue setting up WhatsApp on waba.cloud and take me through the next step (${st.next.title.toLowerCase()}).`,
    });
  if (!nums.length) {
    if (st.complete || !st.next)
      out.push({
        kind: "next",
        title: "Connect a WhatsApp number",
        detail: "A new number, or the one on your WhatsApp Business app.",
        prompt: "Connect a WhatsApp number to my waba.cloud account.",
      });
  } else {
    out.push({
      kind: "idea",
      title: "Send yourself a test message",
      detail: "Check a number end to end.",
      prompt: "Send a test message to my own WhatsApp number.",
    });
    out.push({
      kind: "idea",
      title: "Who's waiting on a reply?",
      detail: "A summary of yesterday's conversations.",
      prompt: "Summarise yesterday's conversations and list anyone waiting on a reply.",
    });
  }
  return out.slice(0, 5);
}

// ─────────────────────────── input schemas ───────────────────────────

const str = z.string().trim();
const optStr = z.string().trim().max(200).optional();
const cursorNum = z.coerce.number().int().positive().optional();
const Q = {
  chats: z.object({
    q: optStr,
    number: optStr,
    before: z.iso.datetime({ offset: true }).optional(),
  }),
  messages: z.object({
    number: optStr,
    direction: z.enum(["in", "out", "echo"]).optional(),
    status: optStr,
    contact: optStr,
    before: z.iso.datetime({ offset: true }).optional(),
  }),
  deliveries: z.object({
    endpoint: optStr,
    status: z.enum(["pending", "succeeded", "failed", "cancelled"]).optional(),
    before: z.iso.datetime({ offset: true }).optional(),
  }),
  activity: z.object({ before: cursorNum }),
  requests: z.object({ ok: z.enum(["true", "false"]).optional(), before: cursorNum }),
  suppressions: z.object({
    reason: z.enum(compliance.REASONS as [compliance.SuppressionReason, ...compliance.SuppressionReason[]]).optional(),
    q: optStr,
    before: z.iso.datetime({ offset: true }).optional(),
  }),
  recipients: z.object({ status: z.enum(["pending", "sending", "sent", "delivered", "read", "failed", "skipped"]).optional(), after: cursorNum }),
  analytics: z.object({
    days: z.coerce
      .number()
      .int()
      .refine((d) => (quality.ANALYTICS_DAYS as readonly number[]).includes(d), "days is 7, 30 or 90.")
      .default(30),
  }),
  templates: z.object({ status: optStr, category: optStr, q: optStr }),
};
const B = {
  switch: z.object({ workspace_id: str.min(1).max(100) }),
  suppressionsAdd: z.object({
    numbers: z.union([z.array(str.max(64)).max(compliance.MAX_BATCH), str.max(64_000)]),
    scope: z.enum(["all", "marketing"]).default("all"),
    reason: z.enum(["imported", "opted_out", "complaint", "manual"]).default("manual"),
    source: str.min(3, "Say where this list came from.").max(200),
  }),
  suppressionsLift: z.object({ wa_id: str.min(1).max(64), reason: str.min(3, "Say why you're removing them.").max(500) }),
  webhookCreate: z.object({ url: str.min(1).max(2000), description: str.max(200).optional(), event_types: z.array(str.max(100)).max(100).default([]) }),
  webhookPatch: z
    .object({
      status: z.enum(["active", "paused"]).optional(),
      url: str.min(1).max(2000).optional(),
      description: str.max(200).optional(),
      event_types: z.array(str.max(100)).max(100).optional(),
    })
    .refine((x) => Object.values(x).some((v) => v !== undefined), "Nothing to change."),
  apiKeyCreate: z.object({
    name: str.min(1, "Give the key a name.").max(60),
    scopes: z
      .array(z.enum(access.ALL_SCOPES))
      .min(1, "Pick at least one permission.")
      .default([...access.ALL_SCOPES]),
  }),
  appRevoke: z.object({ client_id: str.min(1).max(500) }),
  invite: z.object({ email: str.min(3).max(254), role: z.enum(["admin", "member"]).default("member") }),
  role: z.object({ role: z.enum(["admin", "member"]) }),
  name: z.object({ name: str.min(1).max(80) }),
};

// ─────────────────────────── router ───────────────────────────

export function consoleApiRouter(ctx: Ctx) {
  const r = express.Router();
  const json = express.json({ limit: "128kb" });

  r.use((_req, res, next) => {
    res.set({ "cache-control": "no-store", "x-content-type-options": "nosniff" });
    next();
  });

  r.use(consoleSession(ctx));
  r.use(json);

  const workspacesOf = async (email: string) =>
    (await team.membershipsFor(ctx, email)).filter((x) => x.a.status === "active").map((x) => ({ id: x.a.id, name: x.a.name, role: x.m.role }));

  // ── Session ──

  r.get("/me", async (_req, res) => {
    const u = userOf(res);
    const [row, members] = await Promise.all([ctx.db.query.users.findFirst({ where: eq(schema.users.id, u.userId) }), team.listMembers(ctx, u.workspaceId)]);
    const owner = members.find((m) => m.role === "owner");
    res.json({
      user: { email: u.email, name: row?.name ?? null, role: u.role },
      // personal: still named automatically after a personal email signup, so the console shows "waba.cloud".
      workspace: { id: u.workspaceId, name: u.workspaceName, personal: team.hasPersonalDefaultName(u.workspaceName, owner?.email) },
      workspaces: await workspacesOf(u.email),
      can_manage: canManage(u.role),
      site_origin: siteOrigin(ctx.cfg),
      mcp_url: mcpUrl(ctx.cfg),
    });
  });

  r.post("/switch", async (req, res) => {
    const u = userOf(res);
    const b = B.switch.parse(req.body);
    if (!(await workspacesOf(u.email)).some((w) => w.id === b.workspace_id))
      throw new AppError("not_found", "You're not a member of that workspace.", undefined, 404);
    await sessions.switchWorkspace(ctx, u, b.workspace_id);
    res.json({ workspace_id: b.workspace_id });
  });

  r.post("/logout", async (_req, res) => {
    const u = userOf(res);
    await sessions.endSession(ctx, u.userId, u.sessionId);
    res.clearCookie(COOKIE, { path: "/" });
    res.json({ signed_out: true });
  });

  // ── Home ──

  r.get("/home", async (_req, res) => {
    const u = userOf(res);
    const [nums, eps, safety, st, warns] = await Promise.all([
      data.numbersOverview(ctx, u.workspaceId),
      data.webhookHealth(ctx, u.workspaceId),
      safetySummary(ctx, u.workspaceId),
      setup.setupStatus(ctx, u.workspaceId),
      quality.qualityWarnings(ctx, u.workspaceId),
    ]);
    const failing = eps.filter((e) => e.status !== "active" || e.consecutiveFailures > 0);
    const restrictions = restrictionsOut(safety.restrictions);
    res.json({
      workspace: { id: u.workspaceId, name: u.workspaceName },
      numbers: nums.map(numberOut),
      totals_24h: nums.reduce((t, n) => ({ sent: t.sent + n.sent24h, received: t.received + n.received24h, failed: t.failed + n.failed24h }), {
        sent: 0,
        received: 0,
        failed: 0,
      }),
      webhooks: { total: eps.length, healthy: eps.length - failing.length, failing: failing.map(endpointOut) },
      restrictions,
      warnings: warns.filter((w) => w.severity !== "info").slice(0, 3),
      setup: st,
      suggestions: suggest(nums, failing, restrictions.length > 0, st),
      notices: [...systemNotices(nums, failing, restrictions.length > 0), ...(await notices.listNotices(ctx, u.workspaceId))],
      can_connect: Boolean(ctx.cfg.META_APP_ID && ctx.cfg.META_ES_CONFIG_ID) && canManage(u.role),
      /** Numbers this workspace may connect (disconnected ones don't count). More is Enterprise. */
      number_allowance: await numberAllowance(ctx, u.workspaceId),
      /** For Meta's Embedded Signup, which the console opens itself (Facebook's JS SDK). */
      connect:
        ctx.cfg.META_APP_ID && ctx.cfg.META_ES_CONFIG_ID
          ? {
              app_id: ctx.cfg.META_APP_ID,
              config_id: ctx.cfg.META_ES_CONFIG_ID,
              coex_config_id: ctx.cfg.META_ES_COEX_CONFIG_ID || ctx.cfg.META_ES_CONFIG_ID,
              graph_version: ctx.cfg.META_GRAPH_VERSION,
              coexistence: ctx.cfg.META_COEX_ENABLED,
            }
          : null,
    });
  });

  // ── Notices ──

  r.post("/notices/:id/dismiss", async (req, res) => {
    const u = userOf(res);
    const n = await notices.closeNotice(ctx, u.workspaceId, String(req.params.id), actorOf(u), "dismissed");
    res.json({ notice_id: n.id, status: n.status });
  });

  // ── Connect a number: the console opens Meta's signup on the hosted page, then watches for it to finish ──

  r.post("/onboarding", async (req, res) => {
    const u = userOf(res);
    adminOnly(u);
    const { mode } = z.object({ mode: z.enum(["cloud_api", "coexistence"]).default("cloud_api") }).parse(req.body ?? {});
    const s = await startOnboarding(ctx, { workspaceId: u.workspaceId, label: actorOf(u) }, { mode });
    // The token is the hosted link's secret; the console keeps it to finish the signup it opens itself.
    res.status(201).json({ onboarding_id: s.onboarding_id, mode: s.mode, url: s.url, token: new URL(s.url).pathname.split("/").pop(), expires_at: s.expires_at });
  });

  /** The console's own Embedded Signup finished: same as the hosted page's /onboard/:token/complete, for this workspace only. */
  const mine = async (u: User, token: string) => {
    const s = await sessionByToken(ctx, token);
    if (!s || s.workspaceId !== u.workspaceId) throw new AppError("not_found", "Unknown signup. Start again.", undefined, 404);
    return s;
  };
  r.post("/onboarding/complete", async (req, res) => {
    const u = userOf(res);
    adminOnly(u);
    const b = z
      .object({ token: z.string().min(1), code: z.string().min(1), event: z.string(), waba_id: z.string().min(1), phone_number_id: z.string().min(1), business_id: z.string().optional() })
      .parse(req.body);
    await mine(u, b.token);
    res.json(await completeOnboarding(ctx, b.token, { code: b.code, event: b.event, wabaId: b.waba_id, phoneNumberId: b.phone_number_id, businessId: b.business_id }));
  });
  r.post("/onboarding/cancel", async (req, res) => {
    const u = userOf(res);
    const b = z
      .object({ token: z.string().min(1), current_step: z.string().max(100).optional(), error: z.string().max(500).optional(), error_code: z.string().max(40).optional() })
      .parse(req.body);
    await mine(u, b.token);
    await cancelOnboardingByToken(ctx, b.token, { currentStep: b.current_step, error: b.error, errorCode: b.error_code });
    res.json({ ok: true });
  });

  r.get("/onboarding/:id", async (req, res) => {
    const u = userOf(res);
    const s = await getOnboarding(ctx, u.workspaceId, String(req.params.id));
    res.json({ onboarding_id: s.onboarding_id, status: s.status, error: s.error, phone_number_id: s.phone_number_id });
  });

  // ── Number detail ──

  r.get("/numbers/:id", async (req, res) => {
    const u = userOf(res);
    const nums = await data.numbersOverview(ctx, u.workspaceId);
    const n = nums.find((x) => x.metaPhoneNumberId === req.params.id);
    if (!n) throw new AppError("not_found", "Number not found. It may have been disconnected.", undefined, 404);
    const [s, recent, report] = await Promise.all([
      safetySummary(ctx, u.workspaceId),
      data.messagesPage(ctx, u.workspaceId, { phoneNumberId: n.id, limit: 10 }),
      quality.qualityReport(ctx, u.workspaceId, { phone_number_id: n.metaPhoneNumberId, days: 7 }),
    ]);
    const num = report.numbers[0];
    res.json({
      number: { ...numberOut(n), coex_sync: n.mode === "coexistence" ? { contacts: n.coexSync?.smb_app_state_sync, history: n.coexSync?.history } : null },
      safety: { limits: s.limits, usage: s.usage, restrictions: restrictionsOut(s.restrictions) },
      quality: {
        window_days: report.window_days,
        totals: num?.totals ?? null,
        daily: num?.daily ?? [],
        rating_history: num?.rating_history ?? [],
        warnings: report.warnings.filter((w) => w.phone_number_id === n.metaPhoneNumberId || w.template),
        templates: report.templates,
      },
      recent_messages: recent.map(messageOut),
    });
  });

  /** Register a Cloud API number with the two-step PIN it already has (switching from another app or provider). */
  r.post("/numbers/:id/register", async (req, res) => {
    const u = userOf(res);
    adminOnly(u);
    const { pin } = z.object({ pin: z.string().regex(/^\d{6}$/, "The PIN is 6 digits.") }).parse(req.body ?? {});
    res.json(await registerPhone(ctx, actorFor(u), String(req.params.id), pin));
  });

  // ── Chats ──

  r.get("/chats", async (req, res) => {
    const u = userOf(res);
    const f = Q.chats.parse(req.query);
    const nums = await data.numbersOverview(ctx, u.workspaceId);
    const phoneNumberId = f.number ? (nums.find((x) => x.metaPhoneNumberId === f.number)?.id ?? f.number) : undefined;
    const rows = await data.chatsPage(ctx, u.workspaceId, { q: f.q, phoneNumberId, before: f.before, limit: PAGE });
    res.json({
      chats: rows.map((r) => data.chatOut(r, ctx.now())),
      next_before: rows.length === PAGE ? new Date(rows.at(-1)!.activity).toISOString() : null,
      numbers: nums.map((n) => ({ id: n.id, phone_number_id: n.metaPhoneNumberId, display_phone_number: n.displayPhoneNumber })),
    });
  });

  // ── Messages ──

  r.get("/messages", async (req, res) => {
    const u = userOf(res);
    const f = Q.messages.parse(req.query);
    const nums = await data.numbersOverview(ctx, u.workspaceId);
    // `number` takes our id (pn_…) or Meta's phone number id.
    const phoneNumberId = f.number ? (nums.find((x) => x.metaPhoneNumberId === f.number)?.id ?? f.number) : undefined;
    const rows = await data.messagesPage(ctx, u.workspaceId, {
      phoneNumberId,
      direction: f.direction,
      status: f.status,
      waId: f.contact,
      before: f.before,
      limit: PAGE,
    });
    res.json({
      messages: rows.map(messageOut),
      next_before: rows.length === PAGE ? iso(rows.at(-1)!.createdAt) : null,
      numbers: nums.map((n) => ({ id: n.id, phone_number_id: n.metaPhoneNumberId, display_phone_number: n.displayPhoneNumber })),
    });
  });

  r.get("/messages/:id", async (req, res) => {
    const u = userOf(res);
    const m = await data.messageById(ctx, u.workspaceId, String(req.params.id));
    if (!m) throw new AppError("not_found", "Message not found.", undefined, 404);
    res.json({ message: { ...messageOut(m), payload: m.payload, error: m.error, pricing: m.pricing } });
  });

  // ── Webhook deliveries ──

  type DeliveryRow = typeof schema.webhookDeliveries.$inferSelect;
  const deliveryOut = (d: DeliveryRow) => ({
    id: d.id,
    endpoint_id: d.endpointId,
    status: d.status,
    attempt_count: d.attemptCount,
    last_status_code: d.lastStatusCode,
    last_error: d.lastError,
    is_replay: d.isReplay,
    next_attempt_at: d.status === "pending" ? iso(d.nextAttemptAt) : null,
    delivered_at: iso(d.deliveredAt),
    created_at: iso(d.createdAt),
  });

  r.get("/deliveries", async (req, res) => {
    const u = userOf(res);
    const f = Q.deliveries.parse(req.query);
    const [rows, eps] = await Promise.all([
      data.deliveriesPage(ctx, u.workspaceId, { endpointId: f.endpoint, status: f.status, before: f.before, limit: PAGE }),
      data.webhookHealth(ctx, u.workspaceId),
    ]);
    res.json({
      deliveries: rows.map((x) => ({ ...deliveryOut(x.d), event_id: x.eventId, event_type: x.eventType, endpoint_url: x.url })),
      next_before: rows.length === PAGE ? iso(rows.at(-1)!.d.createdAt) : null,
      endpoints: eps.map((e) => ({ id: e.id, url: e.url, host: hostOf(e.url) })),
    });
  });

  r.get("/deliveries/:id", async (req, res) => {
    const u = userOf(res);
    const d = await data.deliveryDetail(ctx, u.workspaceId, String(req.params.id));
    if (!d) throw new AppError("not_found", "Delivery not found.", undefined, 404);
    res.json({
      delivery: { ...deliveryOut(d.d), endpoint_url: d.url },
      event: { id: d.e.id, type: d.e.type, created_at: iso(d.e.createdAt), waba_id: d.e.metaWabaId, phone_number_id: d.e.metaPhoneNumberId, data: d.e.data },
      attempts: d.attempts.map((a) => ({
        id: a.id,
        attempted_at: iso(a.attemptedAt),
        status_code: a.statusCode,
        duration_ms: a.durationMs,
        error: a.error,
        response_snippet: a.responseSnippet,
      })),
      can_replay: canManage(u.role),
    });
  });

  r.post("/deliveries/:id/replay", async (req, res) => {
    const u = userOf(res);
    adminOnly(u);
    const id = String(req.params.id);
    const d = await data.deliveryDetail(ctx, u.workspaceId, id);
    if (!d) throw new AppError("not_found", "Delivery not found.", undefined, 404);
    const out = await webhooks.replay(ctx, u.workspaceId, { endpointId: d.d.endpointId, eventIds: [d.e.id] });
    await access.audit(ctx, u.workspaceId, actorOf(u), "webhook.replayed", id);
    res.json(out);
  });

  // ── Activity (audit log) ──

  r.get("/activity", async (req, res) => {
    const u = userOf(res);
    const f = Q.activity.parse(req.query);
    const [rows, labels] = await Promise.all([
      team.recentAudit(ctx, u.workspaceId, { before: f.before, limit: PAGE }),
      data.credentialLabels(ctx, u.workspaceId),
    ]);
    res.json({
      entries: rows.map((a) => ({
        id: a.id,
        action: a.action,
        actor: a.actor,
        actor_label: actorLabel(a.actor, labels),
        target: a.target,
        detail: a.detail,
        created_at: iso(a.createdAt),
      })),
      next_before: rows.length === PAGE ? rows.at(-1)!.id : null,
    });
  });

  // ── API requests ──

  type ReqRow = typeof schema.apiRequests.$inferSelect;
  const requestOut = (x: ReqRow, labels: Map<string, string>) => ({
    id: x.id,
    operation: x.operation,
    ok: x.ok,
    error_code: x.errorCode,
    via: x.via,
    credential_id: x.credentialId,
    credential_label: labels.get(x.credentialId) ?? (x.via === "api_key" ? "API key" : x.via === "console_agent" ? `Assistant (${x.credentialId})` : "AI app"),
    duration_ms: x.durationMs,
    created_at: iso(x.createdAt),
  });

  r.get("/requests", async (req, res) => {
    const u = userOf(res);
    const f = Q.requests.parse(req.query);
    const [rows, labels] = await Promise.all([
      requestlog.listRequests(ctx, u.workspaceId, { before: f.before, ok: f.ok === undefined ? undefined : f.ok === "true", limit: PAGE }),
      data.credentialLabels(ctx, u.workspaceId),
    ]);
    res.json({ requests: rows.map((x) => requestOut(x, labels)), next_before: rows.length === PAGE ? rows.at(-1)!.id : null });
  });

  const requestDetail = async (u: User, rawId: string, reveal: boolean) => {
    const id = Number(rawId);
    const x = Number.isSafeInteger(id) && id > 0 ? await requestlog.getRequest(ctx, u.workspaceId, id) : undefined;
    if (!x) throw new AppError("not_found", "Request not found.", undefined, 404);
    if (reveal) await access.audit(ctx, u.workspaceId, actorOf(u), "request.revealed", String(x.id), { operation: x.operation });
    const labels = await data.credentialLabels(ctx, u.workspaceId);
    const body = (v: unknown) => (v === null || v === undefined ? null : reveal ? v : requestlog.maskBody(v));
    return {
      request: {
        ...requestOut(x, labels),
        has_body: x.request !== null || x.response !== null,
        revealed: reveal,
        request: body(x.request),
        response: body(x.response),
      },
    };
  };
  r.get("/requests/:id", async (req, res) => void res.json(await requestDetail(userOf(res), String(req.params.id), false)));
  // Any member can reveal (as in the HTML console); every reveal is recorded in Activity.
  r.post("/requests/:id/reveal", async (req, res) => void res.json(await requestDetail(userOf(res), String(req.params.id), true)));

  // ── Broadcasts ──

  const broadcastActions = (u: User, status: string) => {
    const admin = canManage(u.role);
    return {
      pause: admin && ["testing", "running", "scheduled", "awaiting_approval"].includes(status),
      resume: admin && (status === "paused" || status === "awaiting_approval"),
      cancel: admin && !["completed", "cancelled"].includes(status),
    };
  };

  r.get("/broadcasts", async (_req, res) => {
    const u = userOf(res);
    const list = await bc.listBroadcasts(ctx, u.workspaceId, { limit: 50 });
    res.json({ broadcasts: list });
  });

  const broadcastDetail = async (u: User, id: string, q: z.infer<typeof Q.recipients> = {}) => {
    const b = await bc.getBroadcast(ctx, u.workspaceId, id);
    const [page, failed, skipped] = await Promise.all([
      bc.listRecipients(ctx, u.workspaceId, id, { status: q.status, after: q.after, limit: PAGE }),
      bc.listRecipients(ctx, u.workspaceId, id, { status: "failed", limit: 10 }),
      bc.listRecipients(ctx, u.workspaceId, id, { status: "skipped", limit: 10 }),
    ]);
    return {
      broadcast: b,
      actions: broadcastActions(u, b.status),
      recipients: { items: page.recipients, next_after: page.next_after },
      not_sent: [...failed.recipients, ...skipped.recipients],
    };
  };
  r.get("/broadcasts/:id", async (req, res) => {
    const u = userOf(res);
    res.json(await broadcastDetail(u, String(req.params.id), Q.recipients.parse(req.query)));
  });
  for (const [act, fn] of [
    ["pause", bc.pauseBroadcast],
    ["resume", bc.resumeBroadcast],
    ["cancel", bc.cancelBroadcast],
  ] as const) {
    r.post(`/broadcasts/:id/${act}`, async (req, res) => {
      const u = userOf(res);
      adminOnly(u);
      const id = String(req.params.id);
      await fn(ctx, u.workspaceId, actorOf(u), id);
      res.json(await broadcastDetail(u, id));
    });
  }

  // ── Templates ──
  // The same core calls as the MCP template_list / template_get tools: Meta is the source of truth, and
  // each read refreshes the local cache that sending and quality use.

  type Waba = Awaited<ReturnType<typeof listWabas>>[number];
  const templateOut = (t: Awaited<ReturnType<typeof tpl.getTemplate>>, w: Waba) => ({
    id: String(t.id),
    name: String(t.name),
    language: String(t.language),
    category: String(t.category ?? ""),
    status: String(t.status ?? ""),
    quality_score: (t.quality_score as string | null) ?? null,
    rejected_reason: (t.rejected_reason as string | null) ?? null,
    parameter_format: (t.parameter_format as string | undefined) ?? null,
    components: (t.components as unknown[] | undefined) ?? [],
    waba: { id: w.waba_id, name: w.name },
    numbers: w.phone_numbers
      .filter((p) => p.status === "connected")
      .map((p) => ({ phone_number_id: p.phone_number_id, display_phone_number: p.display_phone_number })),
  });
  const connectedWabas = async (workspaceId: string) => (await listWabas(ctx, workspaceId)).filter((w) => w.status === "connected");

  r.get("/templates", async (req, res) => {
    const u = userOf(res);
    const f = Q.templates.parse(req.query);
    const wabas = await connectedWabas(u.workspaceId);
    const all: ReturnType<typeof templateOut>[] = [];
    const unavailable: { waba_id: string; name: string | null; message: string }[] = [];
    await Promise.all(
      wabas.map(async (w) => {
        try {
          const list = await tpl.listTemplates(ctx, u.workspaceId, w.waba_id, { limit: 100 });
          all.push(...list.templates.map((t) => templateOut(t, w)));
        } catch (e) {
          // One WABA failing (an expired token, Meta down) shouldn't hide the others, or its last-known templates.
          unavailable.push({ waba_id: w.waba_id, name: w.name, message: e instanceof AppError ? e.message : "Try again in a minute." });
          const cached = await ctx.db
            .select({ t: schema.templates })
            .from(schema.templates)
            .innerJoin(schema.whatsappAccounts, eq(schema.whatsappAccounts.id, schema.templates.whatsappAccountId))
            .where(and(eq(schema.templates.workspaceId, u.workspaceId), eq(schema.whatsappAccounts.metaWabaId, w.waba_id)));
          all.push(
            ...cached.map(({ t }) =>
              templateOut(
                {
                  id: t.metaTemplateId,
                  name: t.name,
                  language: t.language,
                  category: t.category,
                  status: t.metaStatus,
                  quality_score: t.metaQualityScore,
                  rejected_reason: t.rejectedReason,
                  parameter_format: null,
                  components: t.components,
                },
                w,
              ),
            ),
          );
        }
      }),
    );
    const q = f.q?.toLowerCase();
    const templates = all
      .filter(
        (t) =>
          (!f.status || t.status === f.status.toUpperCase()) &&
          (!f.category || t.category === f.category.toUpperCase()) &&
          (!q || t.name.toLowerCase().includes(q)),
      )
      .sort((a, b) => a.name.localeCompare(b.name) || a.language.localeCompare(b.language));
    res.json({ templates, total: all.length, wabas: wabas.map((w) => ({ id: w.waba_id, name: w.name })), unavailable });
  });

  r.get("/templates/:id", async (req, res) => {
    const u = userOf(res);
    const id = String(req.params.id);
    // Which WABA a template is on comes from the cache a list filled; the template itself is read fresh from Meta.
    const cached = await ctx.db.query.templates.findFirst({
      where: and(eq(schema.templates.workspaceId, u.workspaceId), eq(schema.templates.metaTemplateId, id)),
    });
    const row = cached && (await ctx.db.query.whatsappAccounts.findFirst({ where: eq(schema.whatsappAccounts.id, cached.whatsappAccountId) }));
    const w = row && (await connectedWabas(u.workspaceId)).find((x) => x.waba_id === row.metaWabaId);
    if (!w) throw new AppError("not_found", "Template not found.", undefined, 404);
    res.json({ template: templateOut(await tpl.getTemplate(ctx, u.workspaceId, w.waba_id, id), w) });
  });

  // ── Analytics ──

  r.get("/analytics", async (req, res) => {
    const u = userOf(res);
    const f = Q.analytics.parse(req.query);
    res.json(await quality.workspaceAnalytics(ctx, u.workspaceId, { days: f.days }));
  });

  // ── Do not contact ──

  r.get("/suppressions", async (req, res) => {
    const u = userOf(res);
    const f = Q.suppressions.parse(req.query);
    const [list, counts, overrides] = await Promise.all([
      compliance.listSuppressions(ctx, u.workspaceId, { reason: f.reason, wa_id: f.q || undefined, before: f.before, limit: 100 }),
      compliance.suppressionCounts(ctx, u.workspaceId),
      ctx.db
        .select()
        .from(schema.auditLog)
        .where(and(eq(schema.auditLog.workspaceId, u.workspaceId), eq(schema.auditLog.action, "suppression.overridden")))
        .orderBy(desc(schema.auditLog.createdAt))
        .limit(5),
    ]);
    res.json({
      entries: list.entries,
      next_before: list.next_before,
      counts: Object.fromEntries(compliance.REASONS.map((k) => [k, counts[k] ?? 0])),
      total: Object.values(counts).reduce((a, b) => a + (b ?? 0), 0),
      recent_overrides: overrides.map((a) => ({ id: a.id, actor: a.actor, target: a.target, detail: a.detail, created_at: iso(a.createdAt) })),
      can_manage: canManage(u.role),
    });
  });

  r.post("/suppressions", async (req, res) => {
    const u = userOf(res);
    adminOnly(u);
    const b = B.suppressionsAdd.parse(req.body);
    const numbers = (Array.isArray(b.numbers) ? b.numbers : b.numbers.split(/[\n,;]+/)).map((x) => x.trim()).filter(Boolean);
    if (!numbers.length) throw new AppError("invalid", "Add at least one number.");
    res.json(await compliance.addSuppressions(ctx, u.workspaceId, actorOf(u), { wa_ids: numbers, scope: b.scope, reason: b.reason, source: b.source }));
  });

  r.post("/suppressions/lift", async (req, res) => {
    const u = userOf(res);
    adminOnly(u);
    const b = B.suppressionsLift.parse(req.body);
    res.json(await compliance.liftSuppression(ctx, u.workspaceId, actorOf(u), b.wa_id, b.reason));
  });

  // ── Webhooks ──

  const eventTypes = Object.entries(EVENT_TYPES)
    .filter(([t]) => t !== "webhook.test" && t !== "meta.unhandled")
    .map(([type, description]) => ({ type, description }));

  const loadEndpoint = async (u: User, id: string) => {
    const e = (await data.webhookHealth(ctx, u.workspaceId)).find((x) => x.id === id);
    if (!e) throw new AppError("not_found", "Webhook endpoint not found.", undefined, 404);
    return e;
  };

  r.get("/webhooks", async (_req, res) => {
    const u = userOf(res);
    const eps = await data.webhookHealth(ctx, u.workspaceId);
    res.json({ endpoints: eps.map(endpointOut), event_types: eventTypes, can_manage: canManage(u.role) });
  });

  r.post("/webhooks", async (req, res) => {
    const u = userOf(res);
    adminOnly(u);
    const b = B.webhookCreate.parse(req.body);
    const created = await webhooks.createEndpoint(ctx, u.workspaceId, { url: b.url, description: b.description || undefined, eventTypes: b.event_types });
    await access.audit(ctx, u.workspaceId, actorOf(u), "webhook.created", created.id, { url: created.url });
    res.status(201).json({ endpoint: endpointOut(await loadEndpoint(u, created.id)), secret: created.secret });
  });

  r.patch("/webhooks/:id", async (req, res) => {
    const u = userOf(res);
    adminOnly(u);
    const id = String(req.params.id);
    const b = B.webhookPatch.parse(req.body);
    const before = await loadEndpoint(u, id);
    await webhooks.updateEndpoint(ctx, u.workspaceId, id, { status: b.status, url: b.url, description: b.description, eventTypes: b.event_types });
    if (b.status && b.status !== before.status)
      await access.audit(ctx, u.workspaceId, actorOf(u), `webhook.${b.status === "paused" ? "paused" : "resumed"}`, id);
    if (b.url !== undefined || b.description !== undefined || b.event_types !== undefined)
      await access.audit(ctx, u.workspaceId, actorOf(u), "webhook.updated", id, {
        ...(b.url ? { url: b.url } : {}),
        ...(b.event_types ? { event_types: b.event_types } : {}),
      });
    res.json({ endpoint: endpointOut(await loadEndpoint(u, id)) });
  });

  r.delete("/webhooks/:id", async (req, res) => {
    const u = userOf(res);
    adminOnly(u);
    const id = String(req.params.id);
    await webhooks.deleteEndpoint(ctx, u.workspaceId, id);
    await access.audit(ctx, u.workspaceId, actorOf(u), "webhook.deleted", id);
    res.json({ deleted: id });
  });

  r.post("/webhooks/:id/rotate-secret", async (req, res) => {
    const u = userOf(res);
    adminOnly(u);
    const id = String(req.params.id);
    const out = await webhooks.rotateSecret(ctx, u.workspaceId, id);
    await access.audit(ctx, u.workspaceId, actorOf(u), "webhook.secret_rotated", id);
    res.json({ id, secret: out.secret, previous_secret_valid_until: out.previous_secret_valid_until });
  });

  r.post("/webhooks/:id/test", async (req, res) => {
    const u = userOf(res);
    adminOnly(u);
    // A failed test is a result, not an error: { ok: false, status_code | error }. It's retried like any delivery.
    res.json(await webhooks.testEndpoint(ctx, u.workspaceId, String(req.params.id)));
  });

  // ── API access ──

  let tools: { name: string; title: string; description: string }[] | null = null;
  const toolList = () => {
    if (tools) return tools;
    try {
      tools = [...toolCatalog(ctx)].map(([name, t]) => ({ name, title: t.title ?? name, description: (t.description ?? "").split("\n")[0]!.slice(0, 220) }));
    } catch {
      tools = [];
    }
    return tools;
  };

  r.get("/api-access", async (_req, res) => {
    const u = userOf(res);
    const [keys, apps] = await Promise.all([access.listApiKeys(ctx, u.workspaceId), data.connectedApps(ctx, u.workspaceId)]);
    res.json({
      mcp_url: mcpUrl(ctx.cfg),
      can_manage: canManage(u.role),
      all_scopes: access.ALL_SCOPES,
      keys: keys.map((k) => ({
        id: k.id,
        name: k.name,
        prefix: k.prefix,
        scopes: k.scopes,
        full_access: k.scopes.length === access.ALL_SCOPES.length,
        last_used_at: iso(k.lastUsedAt),
        created_at: iso(k.createdAt),
      })),
      apps: apps.map((a) => ({
        client_id: a.clientId,
        name: a.name,
        scopes: a.scopes.filter((s) => s !== "offline_access"),
        last_authorized_at: iso(a.lastAuthorizedAt),
      })),
      tools: toolList(),
    });
  });

  r.post("/api-keys", async (req, res) => {
    const u = userOf(res);
    adminOnly(u);
    const b = B.apiKeyCreate.parse(req.body);
    const scopes = [...new Set(b.scopes)];
    const k = await access.createApiKey(ctx, u.workspaceId, b.name, scopes);
    await access.audit(ctx, u.workspaceId, actorOf(u), "apikey.created", k.id, { name: b.name, scopes });
    // The full key is shown once, here. Only the prefix is kept readable.
    res
      .status(201)
      .json({
        key: {
          id: k.id,
          name: k.name,
          prefix: k.prefix,
          scopes: k.scopes,
          full_access: k.scopes.length === access.ALL_SCOPES.length,
          last_used_at: null,
          created_at: iso(ctx.now()),
        },
        api_key: k.apiKey,
      });
  });

  r.post("/api-keys/:id/revoke", async (req, res) => {
    const u = userOf(res);
    adminOnly(u);
    const id = String(req.params.id);
    await access.revokeApiKey(ctx, u.workspaceId, id);
    await access.audit(ctx, u.workspaceId, actorOf(u), "apikey.revoked", id);
    res.json({ revoked: id });
  });

  r.post("/apps/revoke", async (req, res) => {
    const u = userOf(res);
    adminOnly(u);
    const b = B.appRevoke.parse(req.body);
    await data.revokeApp(ctx, u.workspaceId, b.client_id, actorOf(u));
    res.json({ revoked: b.client_id });
  });

  // ── Team ──

  r.get("/team", async (_req, res) => {
    const u = userOf(res);
    const admin = canManage(u.role);
    const people = await team.listMembers(ctx, u.workspaceId);
    res.json({
      members: people.map((m) => {
        const you = m.email === u.email;
        return {
          id: m.id,
          email: m.email,
          role: m.role,
          you,
          invited_by: m.invitedBy,
          joined_at: iso(m.joinedAt),
          pending: !m.joinedAt,
          created_at: iso(m.createdAt),
          can_change_role: admin && m.role !== "owner" && !you,
          // Anyone but the owner can leave; admins can remove anyone but the owner.
          can_remove: m.role !== "owner" && (you || admin),
        };
      }),
      can_manage: admin,
      roles: [
        { role: "admin", description: "Everything: API keys, webhooks, connected apps, team and workspace settings." },
        { role: "member", description: "Sees everything, including logs and message content. Can't change settings." },
      ],
    });
  });

  r.post("/team/invite", async (req, res) => {
    const u = userOf(res);
    const b = B.invite.parse(req.body);
    const m = await team.inviteMember(ctx, u.workspaceId, u, { email: b.email, role: b.role });
    res
      .status(201)
      .json({
        member: {
          id: m.id,
          email: m.email,
          role: m.role,
          invited_by: m.invitedBy,
          joined_at: iso(m.joinedAt),
          pending: !m.joinedAt,
          created_at: iso(m.createdAt),
        },
      });
  });

  r.post("/team/:memberId/resend", async (req, res) => {
    const u = userOf(res);
    const m = await team.resendInvite(ctx, u.workspaceId, u, String(req.params.memberId));
    res.json({ resent: m.id, email: m.email });
  });

  r.patch("/team/:memberId", async (req, res) => {
    const u = userOf(res);
    const b = B.role.parse(req.body);
    await team.setRole(ctx, u.workspaceId, u, String(req.params.memberId), b.role);
    res.json({ id: String(req.params.memberId), role: b.role });
  });

  r.delete("/team/:memberId", async (req, res) => {
    const u = userOf(res);
    const id = String(req.params.memberId);
    const target = (await team.listMembers(ctx, u.workspaceId)).find((m) => m.id === id);
    await team.removeMember(ctx, u.workspaceId, u, id);
    // left: true means you left this workspace; this session no longer works for it (send them to /me or sign-in).
    res.json({ removed: id, email: target?.email ?? null, left: target?.email === u.email });
  });

  r.post("/workspace/rename", async (req, res) => {
    const u = userOf(res);
    const b = B.name.parse(req.body);
    await team.renameWorkspace(ctx, u.workspaceId, u, b.name);
    res.json({ workspace: { id: u.workspaceId, name: b.name } });
  });

  // ── Account ──

  r.get("/account", async (_req, res) => {
    const u = userOf(res);
    const [acct, mine, row, owner] = await Promise.all([
      access.getWorkspace(ctx, u.workspaceId),
      sessions.listSessions(ctx, u.userId),
      ctx.db.query.users.findFirst({ where: eq(schema.users.id, u.userId) }),
      ownerEmail(ctx, u.workspaceId),
    ]);
    res.json({
      user: { email: u.email, name: row?.name ?? null, role: u.role },
      workspace: { id: acct.id, name: acct.name, owner_email: owner ?? null, created_at: iso(acct.createdAt), plan: "free" },
      can_manage: canManage(u.role),
      sessions: mine.map((s) => ({
        id: s.id,
        device: device(s.userAgent),
        user_agent: s.userAgent,
        ip: s.ip,
        via: s.via,
        current: s.id === u.sessionId,
        last_seen_at: iso(s.lastSeenAt),
        created_at: iso(s.createdAt),
        expires_at: iso(s.expiresAt),
      })),
    });
  });

  r.post("/account/name", async (req, res) => {
    const u = userOf(res);
    const b = B.name.parse(req.body);
    await ctx.db.update(schema.users).set({ name: b.name, updatedAt: ctx.now() }).where(eq(schema.users.id, u.userId));
    res.json({ user: { email: u.email, name: b.name, role: u.role } });
  });

  r.post("/account/sessions/end-others", async (_req, res) => {
    await sessions.endOtherSessions(ctx, userOf(res));
    res.json({ ended: "others" });
  });

  r.post("/account/sessions/:id/end", async (req, res) => {
    const u = userOf(res);
    const id = String(req.params.id);
    if (id === u.sessionId) throw new AppError("invalid", "That's this browser. Use log out instead.");
    await sessions.endSession(ctx, u.userId, id);
    res.json({ ended: id });
  });

  r.use((_req, res) => void res.status(404).json({ error: { code: "not_found", message: "No such endpoint." } }));

  r.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof AppError) return void res.status(err.status).json({ error: err.toJSON() });
    if (err instanceof z.ZodError)
      return void res
        .status(400)
        .json({
          error: {
            code: "invalid_request",
            message: err.issues[0]?.message ?? "Invalid request.",
            details: { issues: err.issues.map((i) => ({ path: i.path.join("."), message: i.message, code: i.code })) },
          },
        });
    const e = err as { type?: string; status?: number };
    if (e?.type === "entity.parse.failed") return void res.status(400).json({ error: { code: "invalid_json", message: "The request body isn't valid JSON." } });
    if (e?.type === "entity.too.large") return void res.status(413).json({ error: { code: "too_large", message: "The request body is too large." } });
    ctx.log.error({ err }, "console api error");
    res.status(500).json({ error: { code: "internal_error", message: "Something went wrong. Try again." } });
  });

  return r;
}
