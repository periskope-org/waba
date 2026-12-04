/**
 * Service status for waba.cloud/status. Every minute the events role probes each component the way a
 * customer reaches it (through the public load balancer) and records the result:
 *
 *  - api:      GET /healthz answers ok, and POST /mcp without a credential answers 401 (the MCP route is up).
 *  - webhooks: Meta's inbound endpoint answers, and no outbound delivery is overdue (the dispatcher keeps up).
 *  - console:  the sign-in page loads.
 *
 * The latest result per component is in status_components; daily counts are in status_days (the 90-day
 * bars). Incidents are written by an operator (admin API) and shown alongside. Nothing here is estimated:
 * days without probes show as "no data".
 */
import { and, desc, eq, gte, isNull, lt, or, sql } from "drizzle-orm";
import type { Ctx } from "../context.js";
import { schema } from "../db/client.js";
import { mcpUrl } from "../config.js";
import { newId } from "../lib/ids.js";
import { AppError } from "../lib/errors.js";
import { STATUS_COMPONENTS, type COMPONENT_STATE, type INCIDENT_IMPACT, type INCIDENT_STATUS, type IncidentUpdate } from "../db/schema.js";

const { statusComponents, statusDays, incidents, webhookDeliveries } = schema;

export type Component = (typeof STATUS_COMPONENTS)[number];
export type State = (typeof COMPONENT_STATE)[number];
export const COMPONENT_NAMES: Record<Component, string> = { api: "API and MCP", webhooks: "Webhooks", console: "Console" };
export const HISTORY_DAYS = 90;
const SLOW_MS = 2000;
const TIMEOUT_MS = 10_000;
const DAY = 86400_000;

export type Probe = { state: State; latencyMs: number | null; detail: string | null };

/** The website origin: PUBLIC_URL without a leading "mcp." (both hosts serve the same app). */
const siteOrigin = (ctx: Ctx) => {
  const u = new URL(ctx.cfg.PUBLIC_URL);
  u.hostname = u.hostname.replace(/^mcp\./, "");
  return u.origin;
};

async function timed(ctx: Ctx, url: string, init: RequestInit = {}) {
  const started = Date.now();
  try {
    const res = await ctx.fetch(url, { ...init, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
    await res.arrayBuffer().catch(() => undefined);
    return { status: res.status, ms: Date.now() - started, error: null as string | null };
  } catch (e) {
    return { status: 0, ms: Date.now() - started, error: (e as Error).name === "TimeoutError" ? "timed out" : "unreachable" };
  }
}

const verdict = (failed: string | null, ms: number): Probe =>
  failed ? { state: "down", latencyMs: ms, detail: failed } : { state: ms > SLOW_MS ? "degraded" : "operational", latencyMs: ms, detail: ms > SLOW_MS ? "Slow responses" : null };

export async function probeApi(ctx: Ctx): Promise<Probe> {
  const health = await timed(ctx, new URL("/healthz", ctx.cfg.PUBLIC_URL).href);
  const mcp = await timed(ctx, mcpUrl(ctx.cfg), {
    method: "POST",
    headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" }),
  });
  const failed = health.status !== 200 ? `Health check ${health.error ?? `returned ${health.status}`}` : mcp.status !== 401 ? `MCP endpoint ${mcp.error ?? `returned ${mcp.status}`}` : null;
  return verdict(failed, Math.max(health.ms, mcp.ms));
}

export async function probeConsole(ctx: Ctx): Promise<Probe> {
  const r = await timed(ctx, `${siteOrigin(ctx)}/login`);
  return verdict(r.status !== 200 ? `Sign-in page ${r.error ?? `returned ${r.status}`}` : null, r.ms);
}

export async function probeWebhooks(ctx: Ctx): Promise<Probe> {
  // Inbound: Meta's callback URL must answer (a bad verify token gets 403, which is fine).
  const inbound = await timed(ctx, new URL("/webhooks/meta", ctx.cfg.PUBLIC_URL).href);
  if (inbound.status === 0 || inbound.status >= 500) return verdict(`Inbound endpoint ${inbound.error ?? `returned ${inbound.status}`}`, inbound.ms);
  // Outbound: deliveries due more than 5 minutes ago that nobody has picked up mean the dispatcher is behind.
  const now = ctx.now();
  const [row] = await ctx.db
    .select({ n: sql<number>`count(*)::int`, oldest: sql<Date | null>`min(${webhookDeliveries.nextAttemptAt})` })
    .from(webhookDeliveries)
    .where(
      and(
        eq(webhookDeliveries.status, "pending"),
        lt(webhookDeliveries.nextAttemptAt, new Date(now.getTime() - 5 * 60_000)),
        gte(webhookDeliveries.createdAt, new Date(now.getTime() - 3 * DAY)),
        or(isNull(webhookDeliveries.lockedUntil), lt(webhookDeliveries.lockedUntil, now)),
      ),
    );
  const overdue = row?.n ?? 0;
  if (!overdue) return verdict(null, inbound.ms);
  const lagMin = Math.round((now.getTime() - new Date(row!.oldest!).getTime()) / 60_000);
  return lagMin > 15
    ? { state: "down", latencyMs: inbound.ms, detail: `Deliveries delayed by ${lagMin} minutes` }
    : { state: "degraded", latencyMs: inbound.ms, detail: `Deliveries delayed by ${lagMin} minutes` };
}

const PROBES: Record<Component, (ctx: Ctx) => Promise<Probe>> = { api: probeApi, webhooks: probeWebhooks, console: probeConsole };

const utcDay = (d: Date) => d.toISOString().slice(0, 10);

export async function recordProbe(ctx: Ctx, component: Component, p: Probe, at = ctx.now()) {
  await ctx.db
    .insert(statusComponents)
    .values({ component, state: p.state, latencyMs: p.latencyMs, detail: p.detail, checkedAt: at })
    .onConflictDoUpdate({ target: statusComponents.component, set: { state: p.state, latencyMs: p.latencyMs, detail: p.detail, checkedAt: at } });
  const down = p.state === "down" ? 1 : 0;
  const deg = p.state === "degraded" ? 1 : 0;
  await ctx.db
    .insert(statusDays)
    .values({ component, day: utcDay(at), checks: 1, failures: down, degraded: deg })
    .onConflictDoUpdate({
      target: [statusDays.component, statusDays.day],
      set: { checks: sql`${statusDays.checks} + 1`, failures: sql`${statusDays.failures} + ${down}`, degraded: sql`${statusDays.degraded} + ${deg}` },
    });
}

export async function probeAll(ctx: Ctx) {
  const at = ctx.now();
  const results = await Promise.all(
    STATUS_COMPONENTS.map(async (c) => {
      const p = await PROBES[c](ctx).catch((e): Probe => (ctx.log.error({ err: e, component: c }, "status probe crashed"), { state: "down", latencyMs: null, detail: "Check failed" }));
      await recordProbe(ctx, c, p, at);
      return [c, p] as const;
    }),
  );
  const bad = results.filter(([, p]) => p.state !== "operational");
  if (bad.length) ctx.log.warn({ status: Object.fromEntries(bad) }, "status: not all operational");
  return Object.fromEntries(results) as Record<Component, Probe>;
}

/** Every minute on the events role. Returns a stop function. */
export function startStatusProbe(ctx: Ctx, intervalMs = 60_000) {
  const run = () => void probeAll(ctx).catch((e) => ctx.log.error({ err: e }, "status probe failed"));
  const first = setTimeout(run, 15_000);
  const t = setInterval(run, intervalMs);
  return async () => {
    clearTimeout(first);
    clearInterval(t);
  };
}

// ───────────────────────────── Incidents (operator) ─────────────────────────────

type Impact = (typeof INCIDENT_IMPACT)[number];
type IncStatus = (typeof INCIDENT_STATUS)[number];

export async function createIncident(ctx: Ctx, input: { title: string; impact: Impact; components: Component[]; status?: IncStatus; body: string; startedAt?: Date; by?: string }) {
  const now = ctx.now();
  const status = input.status ?? "investigating";
  const [row] = await ctx.db
    .insert(incidents)
    .values({
      id: newId("inc"),
      title: input.title,
      impact: input.impact,
      status,
      components: input.components,
      updates: [{ at: now.toISOString(), status, body: input.body }],
      startedAt: input.startedAt ?? now,
      resolvedAt: status === "resolved" ? now : null,
      createdBy: input.by ?? null,
    })
    .returning();
  return row!;
}

export async function updateIncident(ctx: Ctx, id: string, input: { status: IncStatus; body: string; title?: string; components?: Component[] }) {
  const [cur] = await ctx.db.select().from(incidents).where(eq(incidents.id, id));
  if (!cur) throw new AppError("not_found", `Incident ${id} not found`, "GET /admin/incidents lists them.", 404);
  const now = ctx.now();
  const updates: IncidentUpdate[] = [...cur.updates, { at: now.toISOString(), status: input.status, body: input.body }];
  const [row] = await ctx.db
    .update(incidents)
    .set({
      status: input.status,
      updates,
      title: input.title ?? cur.title,
      components: input.components ?? cur.components,
      resolvedAt: input.status === "resolved" ? (cur.resolvedAt ?? now) : null,
      updatedAt: now,
    })
    .where(eq(incidents.id, id))
    .returning();
  return row!;
}

export const listIncidents = (ctx: Ctx, limit = 50) => ctx.db.select().from(incidents).orderBy(desc(incidents.startedAt)).limit(limit);

// ───────────────────────────── Summary (public) ─────────────────────────────

/** none = no probes that day; ok; minor = some failed or slow probes, or a minor incident; major = >1% down, or a major incident. */
export type DayLevel = "none" | "ok" | "minor" | "major" | "maintenance";
export type DaySummary = { date: string; checks: number; uptime: number | null; level: DayLevel; incidents: string[] };
export type ComponentSummary = { id: Component | "overall"; name: string; state: State | "maintenance" | "unknown"; detail: string | null; checked_at: string | null; uptime: number | null; days: DaySummary[] };

const RANK: Record<string, number> = { operational: 0, maintenance: 1, degraded: 2, unknown: 2, down: 3 };
const LRANK: Record<DayLevel, number> = { none: 0, ok: 1, maintenance: 2, minor: 3, major: 4 };
const worst = <T extends string>(xs: T[], rank: Record<string, number>, empty: T) => xs.reduce((a, b) => (rank[b]! > rank[a]! ? b : a), empty);

function dayLevel(checks: number, failures: number, degraded: number): DayLevel {
  if (!checks) return "none";
  if (failures / checks > 0.01) return "major";
  if (failures || degraded / checks > 0.05) return "minor";
  return "ok";
}

export async function statusSummary(ctx: Ctx, days = HISTORY_DAYS) {
  const now = ctx.now();
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const dates = Array.from({ length: days }, (_, i) => utcDay(new Date(today - (days - 1 - i) * DAY)));
  const since = new Date(today - (days - 1) * DAY);

  const [current, counts, incs] = await Promise.all([
    ctx.db.select().from(statusComponents),
    ctx.db.select().from(statusDays).where(gte(statusDays.day, dates[0]!)),
    ctx.db
      .select()
      .from(incidents)
      .where(or(isNull(incidents.resolvedAt), gte(incidents.resolvedAt, since)))
      .orderBy(desc(incidents.startedAt))
      .limit(100),
  ]);

  const incidentDays = (inc: (typeof incs)[number]) => {
    const from = utcDay(inc.startedAt);
    const to = utcDay(inc.resolvedAt ?? now);
    return dates.filter((d) => d >= from && d <= to);
  };
  const active = incs.filter((i) => !i.resolvedAt);

  const components: ComponentSummary[] = STATUS_COMPONENTS.map((c) => {
    const cur = current.find((r) => r.component === c);
    const fresh = cur && now.getTime() - cur.checkedAt.getTime() < 5 * 60_000;
    let state: ComponentSummary["state"] = fresh ? cur!.state : "unknown";
    let detail = fresh ? cur!.detail : cur ? "No recent checks" : "Not checked yet";
    for (const i of active.filter((i) => i.components.includes(c))) {
      const s = i.impact === "major" ? "down" : i.impact === "minor" ? "degraded" : "maintenance";
      if (RANK[s]! > RANK[state]!) [state, detail] = [s, i.title];
    }
    let checks = 0;
    let failures = 0;
    const ds = dates.map((date): DaySummary => {
      const r = counts.find((x) => x.component === c && x.day === date);
      checks += r?.checks ?? 0;
      failures += r?.failures ?? 0;
      let level = dayLevel(r?.checks ?? 0, r?.failures ?? 0, r?.degraded ?? 0);
      const onDay = incs.filter((i) => i.components.includes(c) && incidentDays(i).includes(date));
      for (const i of onDay) {
        const l: DayLevel = i.impact === "major" ? "major" : i.impact === "minor" ? "minor" : "maintenance";
        if (LRANK[l] > LRANK[level]) level = l;
      }
      return { date, checks: r?.checks ?? 0, uptime: r?.checks ? (r.checks - r.failures) / r.checks : null, level, incidents: onDay.map((i) => i.title) };
    });
    return { id: c, name: COMPONENT_NAMES[c], state, detail, checked_at: cur?.checkedAt.toISOString() ?? null, uptime: checks ? (checks - failures) / checks : null, days: ds };
  });

  const overallDays = dates.map((date, i): DaySummary => {
    const per = components.map((c) => c.days[i]!);
    const ups = per.map((d) => d.uptime).filter((u): u is number => u !== null);
    return {
      date,
      checks: per.reduce((a, d) => a + d.checks, 0),
      uptime: ups.length ? Math.min(...ups) : null,
      level: worst(per.map((d) => d.level), LRANK, "none" as DayLevel),
      incidents: [...new Set(per.flatMap((d) => d.incidents))],
    };
  });
  const ups = components.map((c) => c.uptime).filter((u): u is number => u !== null);
  const overallState = worst(components.map((c) => c.state), RANK, "operational" as ComponentSummary["state"]);
  const overall: ComponentSummary = {
    id: "overall",
    name: "Overall",
    state: overallState,
    detail: null,
    checked_at: components.map((c) => c.checked_at).filter(Boolean).sort().at(-1) ?? null,
    uptime: ups.length ? Math.min(...ups) : null,
    days: overallDays,
  };
  const headline =
    overallState === "operational"
      ? "All systems operational"
      : overallState === "maintenance"
        ? "Scheduled maintenance in progress"
        : overallState === "unknown"
          ? "Status checks are not reporting"
          : overallState === "down"
            ? "Major outage"
            : "Some systems degraded";

  return {
    headline,
    state: overallState,
    updated_at: overall.checked_at,
    components: [overall, ...components],
    incidents: incs.map((i) => ({
      id: i.id,
      title: i.title,
      impact: i.impact,
      status: i.status,
      components: i.components,
      started_at: i.startedAt.toISOString(),
      resolved_at: i.resolvedAt?.toISOString() ?? null,
      updates: [...i.updates].reverse(),
    })),
  };
}

export type StatusSummary = Awaited<ReturnType<typeof statusSummary>>;

/** Old daily counts aren't shown after 90 days; keep a little longer, then drop. */
export async function pruneStatus(ctx: Ctx) {
  const cutoff = utcDay(new Date(ctx.now().getTime() - (HISTORY_DAYS + 30) * DAY));
  const r = await ctx.db.delete(statusDays).where(lt(statusDays.day, cutoff)).returning({ d: statusDays.day });
  return r.length;
}
