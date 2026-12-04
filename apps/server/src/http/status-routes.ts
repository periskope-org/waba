/**
 * Service status for agents and the website: /status.json (the website's status page reads it) and
 * /status.md, from core/status.ts. A browser opening /status here is sent to the website's page.
 */
import type { Express, Response } from "express";
import type { Ctx } from "../context.js";
import { siteOrigin } from "../config.js";
import { statusSummary, HISTORY_DAYS, COMPONENT_NAMES, type StatusSummary } from "../core/status.js";
import { queryOf, wantsMarkdown } from "./markdown.js";

const STATE_LABEL: Record<string, string> = { operational: "Operational", degraded: "Degraded", down: "Outage", maintenance: "Maintenance", unknown: "No data" };
const IMPACT_LABEL: Record<string, string> = { minor: "Minor", major: "Major", maintenance: "Maintenance" };
const STATUS_LABEL: Record<string, string> = { investigating: "Investigating", identified: "Identified", monitoring: "Monitoring", resolved: "Resolved" };

const pct = (u: number | null) => (u === null ? "No data" : `${(Math.floor(u * 10000) / 100).toFixed(2)}% uptime`);
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC";

export function statusMarkdown(s: StatusSummary) {
  const lines = [`# waba.cloud status`, "", `**${s.headline}.**${s.updated_at ? ` Checked ${when(s.updated_at)}.` : ""}`, "", "| Component | Now | Uptime, last 90 days |", "|---|---|---|"];
  for (const c of s.components) lines.push(`| ${c.name} | ${STATE_LABEL[c.state]}${c.detail ? `: ${c.detail}` : ""} | ${pct(c.uptime)} |`);
  lines.push("", "## Incidents", "");
  if (!s.incidents.length) lines.push(`No incidents in the last ${HISTORY_DAYS} days.`);
  for (const i of s.incidents) {
    lines.push(`### ${i.title}`, "", `${IMPACT_LABEL[i.impact]} · ${i.components.map((c) => COMPONENT_NAMES[c as keyof typeof COMPONENT_NAMES] ?? c).join(", ")} · started ${when(i.started_at)}${i.resolved_at ? ` · resolved ${when(i.resolved_at)}` : ""}`, "");
    for (const u of i.updates) lines.push(`- **${STATUS_LABEL[u.status]}** (${when(u.at)}): ${u.body}`);
    lines.push("");
  }
  lines.push("Machine-readable: /status.json");
  return lines.join("\n");
}

export function mountStatus(app: Express, ctx: Ctx) {
  // A short cache keeps a traffic spike on the status page from becoming database load.
  let cache: { at: number; data: StatusSummary } | null = null;
  const summary = async () => {
    if (cache && Date.now() - cache.at < 20_000) return cache.data;
    const data = await statusSummary(ctx);
    cache = { at: Date.now(), data };
    return data;
  };
  const fail = (e: unknown) => ctx.log.error({ err: e }, "status failed");
  app.get("/status.json", async (_req, res) => {
    try {
      res.set("cache-control", "public, max-age=30").set("access-control-allow-origin", "*").json(await summary());
    } catch (e) {
      fail(e);
      res.status(503).json({ error: { code: "unavailable", message: "Status is unavailable right now." } });
    }
  });
  const sendMd = async (res: Response) => {
    try {
      res.type("text/markdown; charset=utf-8").set("cache-control", "public, max-age=30").send(statusMarkdown(await summary()));
    } catch (e) {
      fail(e);
      res.status(503).type("text/plain").send("Status is unavailable right now. Email support@waba.cloud.");
    }
  };
  app.get("/status.md", (_req, res) => sendMd(res));
  app.get("/status", (req, res) => {
    res.vary("Accept");
    if (wantsMarkdown(req)) return sendMd(res);
    res.redirect(302, `${siteOrigin(ctx.cfg)}/status${queryOf(req)}`);
  });
}
