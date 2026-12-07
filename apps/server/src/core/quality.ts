/**
 * Quality: how messages land, per number and per template, and early warnings before Meta lowers
 * a number's rating or limit. Restrictions (safety.ts) are the hard stop; these are the signs that
 * come first, each with what to do about it.
 */
import { and, desc, eq, gt, inArray, sql } from "drizzle-orm";
import type { Ctx } from "../context.js";
import { schema } from "../db/client.js";
import { emitEvent } from "./events.js";
import { CUSTOMER_REASONS } from "./compliance.js";
import { limitsFor, newConversations, HEALTH } from "./safety.js";

const { messages, phoneNumbers, templates, events, workspaces, suppressions } = schema;
const DAY = 86400_000;

export type Severity = "info" | "warn" | "critical";
export interface Warning {
  key: string;
  severity: Severity;
  phone_number_id: string | null;
  template: string | null;
  title: string;
  detail: string;
  what_to_do: string;
  cookbook: string;
}

/** Thresholds for warnings. Deliberately below the automatic restrictions in safety.HEALTH. */
export const WARN = {
  minSends: 30,
  optOutRate: 0.01,
  undeliverableRate: 0.1,
  engagementLimitedRate: 0.05,
  qualityWithheldRate: 0.05,
  lowReadRate: 0.25,
  minDeliveredForRead: 100,
  dailyLimitShare: 0.9,
};

const CUSTOMER = sql.raw(CUSTOMER_REASONS.map((r) => `'${r}'`).join(","));
const ratio = (a: number, b: number) => (b ? Math.round((a / b) * 1000) / 1000 : 0);

/** Outbound sends with outcomes over a window, grouped by number (and optionally template). */
async function outcomes(ctx: Ctx, workspaceId: string, since: Date, byTemplate: boolean) {
  const tplName = sql<string | null>`${messages.payload} -> 'template' ->> 'name'`;
  const res = await ctx.db
    .select({
      pn: messages.phoneNumberId,
      template: byTemplate ? tplName : sql<string | null>`null`,
      sent: sql<number>`count(*)::int`,
      delivered: sql<number>`count(*) filter (where ${messages.status} in ('delivered','read'))::int`,
      read: sql<number>`count(*) filter (where ${messages.status} = 'read')::int`,
      failed: sql<number>`count(*) filter (where ${messages.status} = 'failed')::int`,
      undeliverable: sql<number>`count(*) filter (where ${messages.error}::text like '%131026%')::int`,
      engagement_limited: sql<number>`count(*) filter (where ${messages.error}::text like '%131049%')::int`,
      // From March 2027 Meta returns 131066 (not 131049) when it withholds marketing for template quality or max price.
      quality_withheld: sql<number>`count(*) filter (where ${messages.error}::text like '%131066%')::int`,
      // Outer columns are spelled out: drizzle leaves them unqualified, which would bind them to the subquery's table.
      replied: sql<number>`count(*) filter (where exists (select 1 from messages i where i.chat_id = "messages"."chat_id" and i.direction = 'in' and i.created_at > "messages"."created_at" and i.created_at < "messages"."created_at" + interval '24 hours'))::int`,
      opted_out: sql<number>`count(*) filter (where exists (select 1 from suppressions s where s.customer_id = "messages"."customer_id" and s.reason in (${CUSTOMER}) and s.created_at >= "messages"."created_at" and s.created_at < "messages"."created_at" + interval '24 hours'))::int`,
    })
    .from(messages)
    .where(and(eq(messages.workspaceId, workspaceId), eq(messages.direction, "out"), byTemplate ? eq(messages.type, "template") : sql`true`, gt(messages.createdAt, since)))
    .groupBy(messages.phoneNumberId, ...(byTemplate ? [tplName] : []));
  return res.map((r) => ({
    ...r,
    rates: {
      delivery: ratio(r.delivered, r.sent),
      read: ratio(r.read, r.delivered),
      reply: ratio(r.replied, r.sent),
      failure: ratio(r.failed, r.sent),
      opt_out: ratio(r.opted_out, r.sent),
    },
  }));
}

/** Per-day counts, oldest first. phoneNumberId is our id (pn_…); without it, the whole workspace. */
async function daily(ctx: Ctx, workspaceId: string, phoneNumberId: string | null, days: number) {
  const since = new Date(ctx.now().getTime() - days * DAY);
  const day = sql<string>`to_char(${messages.createdAt} at time zone 'UTC', 'YYYY-MM-DD')`;
  return ctx.db
    .select({
      date: day,
      sent: sql<number>`count(*) filter (where ${messages.direction} <> 'in')::int`,
      delivered: sql<number>`count(*) filter (where ${messages.direction} <> 'in' and ${messages.status} in ('delivered','read'))::int`,
      read: sql<number>`count(*) filter (where ${messages.direction} <> 'in' and ${messages.status} = 'read')::int`,
      failed: sql<number>`count(*) filter (where ${messages.status} = 'failed')::int`,
      received: sql<number>`count(*) filter (where ${messages.direction} = 'in')::int`,
    })
    .from(messages)
    .where(and(eq(messages.workspaceId, workspaceId), phoneNumberId ? eq(messages.phoneNumberId, phoneNumberId) : sql`true`, gt(messages.createdAt, since)))
    .groupBy(day)
    .orderBy(day);
}

const CB = (name: string) => `waba://cookbook/${name}`;

/** Signals that come before a downgrade, with what to do. Newest data: the last 24 hours. */
export async function qualityWarnings(ctx: Ctx, workspaceId: string): Promise<Warning[]> {
  const now = ctx.now();
  const phones = await ctx.db.select().from(phoneNumbers).where(and(eq(phoneNumbers.workspaceId, workspaceId), eq(phoneNumbers.status, "connected")));
  const out: Warning[] = [];
  const last24 = await outcomes(ctx, workspaceId, new Date(now.getTime() - DAY), false);
  for (const p of phones) {
    const label = p.displayPhoneNumber ?? p.metaPhoneNumberId;
    const pn = p.metaPhoneNumberId;
    if (p.metaQualityRating === "RED" || p.marketingPausedReason)
      out.push({
        key: `rating_red:${pn}`,
        severity: "critical",
        phone_number_id: pn,
        template: null,
        title: `${label}: quality is low`,
        detail: p.marketingPausedReason ?? "Meta rates this number's quality low (red), based on blocks and reports from recipients over the last 7 days.",
        what_to_do: "Stop marketing from this number. Only reply to customers and send expected utility messages until Meta raises the rating (usually 7 days of clean sending). Review who was messaged and why they blocked.",
        cookbook: CB("number-health"),
      });
    else if (p.metaQualityRating === "YELLOW")
      out.push({
        key: `rating_yellow:${pn}`,
        severity: "warn",
        phone_number_id: pn,
        template: null,
        title: `${label}: quality is medium`,
        detail: "Meta has seen more blocks or reports than usual. If it drops to low, the messaging limit can fall and marketing may be paused.",
        what_to_do: "Slow down marketing, send only to people who opted in recently and engage, and make messages more relevant. Pause broadcasts to cold segments.",
        cookbook: CB("number-health"),
      });
    const o = last24.find((x) => x.pn === p.id);
    if (!o || o.sent < WARN.minSends) continue;
    if (o.rates.opt_out >= WARN.optOutRate)
      out.push({
        key: `opt_outs:${pn}`,
        severity: o.rates.opt_out >= HEALTH.maxOptOutRate / 2 ? "warn" : "info",
        phone_number_id: pn,
        template: null,
        title: `${label}: ${Math.round(o.rates.opt_out * 1000) / 10}% opted out in the last 24h`,
        detail: `${o.opted_out} of ${o.sent} people messaged asked to stop. People who opt out often also block or report, which lowers the quality rating. Marketing is restricted automatically at ${Math.round(HEALTH.maxOptOutRate * 100)}%.`,
        what_to_do: "Check which template and audience caused it (quality_report templates). Narrow the audience to recent, engaged opt-ins and send less often.",
        cookbook: CB("number-health"),
      });
    const undeliverable = ratio(o.undeliverable, o.sent);
    if (undeliverable >= WARN.undeliverableRate)
      out.push({
        key: `undeliverable:${pn}`,
        severity: "warn",
        phone_number_id: pn,
        template: null,
        title: `${label}: ${Math.round(undeliverable * 100)}% couldn't be delivered`,
        detail: `${o.undeliverable} messages failed with Meta error 131026: the number isn't on WhatsApp, or the person can't receive messages from businesses. A high share usually means an old or purchased list.`,
        what_to_do: "Remove these numbers from future sends (broadcast_recipients status=failed shows them) and check where the list came from.",
        cookbook: CB("number-health"),
      });
    const limited = ratio(o.engagement_limited, o.sent);
    if (limited >= WARN.engagementLimitedRate)
      out.push({
        key: `engagement_limited:${pn}`,
        severity: "warn",
        phone_number_id: pn,
        template: null,
        title: `${label}: Meta is holding back marketing messages`,
        detail: `${o.engagement_limited} marketing messages weren't delivered (Meta error 131049): Meta limits how many marketing messages each person gets from all businesses, and skips those it expects them to ignore.`,
        what_to_do: "Don't resend right away. Send to people who engaged recently, make the offer more relevant, and space messages out; retry those people after a day or more.",
        cookbook: CB("campaigns"),
      });
    const withheld = ratio(o.quality_withheld, o.sent);
    if (withheld >= WARN.qualityWithheldRate)
      out.push({
        key: `quality_withheld:${pn}`,
        severity: "warn",
        phone_number_id: pn,
        template: null,
        title: `${label}: Meta is withholding marketing messages over template quality or price`,
        detail: `${o.quality_withheld} marketing messages weren't delivered (Meta error 131066): Meta held them back because of the template's quality or, for max price templates, the price.`,
        what_to_do: "Check quality_score in template_list and rewrite low-scoring templates, and send to fewer, more engaged people. Don't resend the same template unchanged.",
        cookbook: CB("campaigns"),
      });
    if (o.delivered >= WARN.minDeliveredForRead && o.rates.read < WARN.lowReadRate)
      out.push({
        key: `low_read:${pn}`,
        severity: "info",
        phone_number_id: pn,
        template: null,
        title: `${label}: only ${Math.round(o.rates.read * 100)}% of delivered messages were read`,
        detail: "Low reads mean people aren't interested. Meta uses engagement to decide how many marketing messages to deliver.",
        what_to_do: "Improve the first line and timing (send when the audience is usually active), and target smaller, more interested groups.",
        cookbook: CB("formatting"),
      });
  }
  const tpls = await ctx.db.select().from(templates).where(and(eq(templates.workspaceId, workspaceId), inArray(templates.metaQualityScore, ["RED", "YELLOW"])));
  for (const t of tpls)
    out.push({
      key: `template_quality:${t.name}:${t.language}`,
      severity: t.metaQualityScore === "RED" ? "warn" : "info",
      phone_number_id: null,
      template: t.name,
      title: `Template ${t.name} (${t.language}) has ${t.metaQualityScore === "RED" ? "low" : "medium"} quality`,
      detail: "Meta scores each template from recipients' blocks, reports and reads. Low-quality templates get paused (first for 3 hours, then 6, then disabled).",
      what_to_do: "Stop sending this template to broad audiences. Rewrite it to be shorter and more relevant, with a clear reason to read, and send it only to people who asked.",
      cookbook: CB("templates"),
    });
  const acct = await ctx.db.query.workspaces.findFirst({ where: eq(workspaces.id, workspaceId) });
  if (acct) {
    const limits = await limitsFor(ctx, acct);
    const used = await newConversations(ctx, workspaceId);
    if (used >= limits.new_conversations_per_day * WARN.dailyLimitShare)
      out.push({
        key: "daily_limit",
        severity: "info",
        phone_number_id: null,
        template: null,
        title: `Used ${used} of ${limits.new_conversations_per_day} new conversations today`,
        detail: "New conversations (templates to people who haven't written in 24h) are capped per day.",
        what_to_do: limits.trusted
          ? "Spread large sends over days; broadcasts do this automatically."
          : "The cap rises after Meta business verification and good quality. Spread large sends over days; broadcasts do this automatically.",
        cookbook: CB("campaigns"),
      });
  }
  const rank: Record<Severity, number> = { critical: 0, warn: 1, info: 2 };
  return out.sort((a, b) => rank[a.severity] - rank[b.severity]);
}

export async function qualityReport(ctx: Ctx, workspaceId: string, q: { phone_number_id?: string; days?: number } = {}) {
  const days = Math.min(Math.max(q.days ?? 7, 1), 30);
  const since = new Date(ctx.now().getTime() - days * DAY);
  const phones = (await ctx.db.select().from(phoneNumbers).where(and(eq(phoneNumbers.workspaceId, workspaceId), eq(phoneNumbers.status, "connected")))).filter((p) => !q.phone_number_id || p.metaPhoneNumberId === q.phone_number_id);
  const [byNumber, byTemplate, tplRows, history] = await Promise.all([
    outcomes(ctx, workspaceId, since, false),
    outcomes(ctx, workspaceId, since, true),
    ctx.db.select().from(templates).where(eq(templates.workspaceId, workspaceId)),
    ctx.db
      .select()
      .from(events)
      .where(and(eq(events.workspaceId, workspaceId), inArray(events.type, ["phone_number.quality_updated", "template.quality_updated"]), gt(events.createdAt, new Date(ctx.now().getTime() - 30 * DAY))))
      .orderBy(desc(events.createdAt))
      .limit(50),
  ]);
  const numbers = [];
  for (const p of phones) {
    const o = byNumber.find((x) => x.pn === p.id);
    numbers.push({
      phone_number_id: p.metaPhoneNumberId,
      display_phone_number: p.displayPhoneNumber,
      quality_rating: p.metaQualityRating,
      messaging_limit: p.metaMessagingLimit,
      marketing_paused: p.marketingPausedReason,
      totals: o ? { sent: o.sent, delivered: o.delivered, read: o.read, failed: o.failed, replied: o.replied, opted_out: o.opted_out, rates: o.rates } : null,
      daily: await daily(ctx, workspaceId, p.id, days),
      rating_history: history
        .filter((e) => e.type === "phone_number.quality_updated" && (e.metaPhoneNumberId === p.metaPhoneNumberId || !e.metaPhoneNumberId))
        .map((e) => ({ at: e.createdAt.toISOString(), event: (e.data as { event?: string }).event ?? null, limit: (e.data as { current_limit?: string }).current_limit ?? null })),
    });
  }
  const metaOf = new Map(phones.map((p) => [p.id, p.metaPhoneNumberId]));
  const tpl = byTemplate
    .filter((x) => x.template && (!q.phone_number_id || metaOf.get(x.pn) === q.phone_number_id))
    .map((x) => {
      const meta = tplRows.find((t) => t.name === x.template);
      return {
        template: x.template,
        phone_number_id: metaOf.get(x.pn) ?? null,
        category: meta?.category ?? null,
        meta_quality: meta?.metaQualityScore ?? null,
        sent: x.sent,
        delivered: x.delivered,
        read: x.read,
        failed: x.failed,
        replied: x.replied,
        opted_out: x.opted_out,
        rates: x.rates,
      };
    })
    .sort((a, b) => b.sent - a.sent);
  const warnings = (await qualityWarnings(ctx, workspaceId)).filter((w) => !q.phone_number_id || !w.phone_number_id || w.phone_number_id === q.phone_number_id);
  return {
    window_days: days,
    warnings,
    numbers,
    templates: tpl,
    how_to_read: "Rates: delivery = delivered/sent, read = read/delivered, reply and opt_out = share of people who replied or opted out within 24h of a message. Healthy marketing usually reads above 40% with opt-outs well under 1%.",
  };
}

export const ANALYTICS_DAYS = [7, 30, 90] as const;

/**
 * Workspace-wide figures for the console's Analytics page: a gap-free daily series, totals and rates,
 * each number's quality and the top templates. Built from the same queries as qualityReport.
 */
export async function workspaceAnalytics(ctx: Ctx, workspaceId: string, q: { days?: number } = {}) {
  const days = Math.min(Math.max(Math.round(q.days ?? 30), 1), 90);
  const since = new Date(ctx.now().getTime() - days * DAY);
  const [phones, byNumber, byTemplate, tplRows, rows] = await Promise.all([
    ctx.db.select().from(phoneNumbers).where(and(eq(phoneNumbers.workspaceId, workspaceId), eq(phoneNumbers.status, "connected"))),
    outcomes(ctx, workspaceId, since, false),
    outcomes(ctx, workspaceId, since, true),
    ctx.db.select().from(templates).where(eq(templates.workspaceId, workspaceId)),
    daily(ctx, workspaceId, null, days),
  ]);

  // Every day in the window, including quiet ones, so a chart has a continuous axis.
  const byDate = new Map(rows.map((r) => [r.date, r]));
  const series = [];
  for (let i = days - 1; i >= 0; i--) {
    const date = new Date(ctx.now().getTime() - i * DAY).toISOString().slice(0, 10);
    const r = byDate.get(date);
    series.push({ date, sent: r?.sent ?? 0, delivered: r?.delivered ?? 0, read: r?.read ?? 0, failed: r?.failed ?? 0, received: r?.received ?? 0 });
  }

  const sum = <T extends Record<string, unknown>>(xs: T[], k: keyof T) => xs.reduce((t, x) => t + (x[k] as number), 0);
  const counts = (xs: typeof byNumber) => {
    const c = { sent: sum(xs, "sent"), delivered: sum(xs, "delivered"), read: sum(xs, "read"), failed: sum(xs, "failed"), replied: sum(xs, "replied"), opted_out: sum(xs, "opted_out") };
    return { ...c, rates: { delivery: ratio(c.delivered, c.sent), read: ratio(c.read, c.delivered), reply: ratio(c.replied, c.sent), failure: ratio(c.failed, c.sent), opt_out: ratio(c.opted_out, c.sent) } };
  };

  const names = [...new Set(byTemplate.map((x) => x.template).filter((x): x is string => !!x))];
  const topTemplates = names
    .map((name) => {
      const meta = tplRows.find((t) => t.name === name);
      return { template: name, category: meta?.category ?? null, meta_quality: meta?.metaQualityScore ?? null, ...counts(byTemplate.filter((x) => x.template === name)) };
    })
    .sort((a, b) => b.sent - a.sent)
    .slice(0, 10);

  return {
    window_days: days,
    totals: { ...counts(byNumber), received: sum(series, "received") },
    daily: series,
    numbers: phones.map((p) => {
      const o = byNumber.filter((x) => x.pn === p.id);
      return {
        phone_number_id: p.metaPhoneNumberId,
        display_phone_number: p.displayPhoneNumber,
        verified_name: p.verifiedName,
        quality_rating: p.metaQualityRating,
        messaging_limit: p.metaMessagingLimit,
        marketing_paused: p.marketingPausedReason,
        totals: o.length ? counts(o) : null,
      };
    }),
    templates: topTemplates,
  };
}

/** Hourly: emit quality.warning for new warn/critical signals (once per signal per day). */
export async function scanQuality(ctx: Ctx) {
  const accts = await ctx.db.selectDistinct({ id: phoneNumbers.workspaceId }).from(phoneNumbers);
  const day = ctx.now().toISOString().slice(0, 10);
  for (const a of accts) {
    for (const w of await qualityWarnings(ctx, a.id)) {
      if (w.severity === "info") continue;
      await emitEvent(ctx, { workspaceId: a.id, type: "quality.warning", metaPhoneNumberId: w.phone_number_id, data: { ...w }, dedupeKey: `qw:${w.key}:${day}` });
    }
  }
}
