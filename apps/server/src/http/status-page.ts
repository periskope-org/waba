/**
 * waba.cloud/status: live component status, 90 days of uptime bars and incidents, from core/status.ts.
 * Also /status.json (the home page's uptime card reads it) and markdown for agents.
 */
import type { Express, Request } from "express";
import type { Ctx } from "../context.js";
import { statusSummary, HISTORY_DAYS, COMPONENT_NAMES, type StatusSummary, type DaySummary } from "../core/status.js";
import { esc, headCommon } from "./theme.js";
import { BASE_CSS, nav, footer, NAV_JS } from "./site.js";

const STATE_LABEL: Record<string, string> = { operational: "Operational", degraded: "Degraded", down: "Outage", maintenance: "Maintenance", unknown: "No data" };
const IMPACT_LABEL: Record<string, string> = { minor: "Minor", major: "Major", maintenance: "Maintenance" };
const STATUS_LABEL: Record<string, string> = { investigating: "Investigating", identified: "Identified", monitoring: "Monitoring", resolved: "Resolved" };

const pct = (u: number | null) => (u === null ? "No data" : `${(Math.floor(u * 10000) / 100).toFixed(2)}% uptime`);
const when = (iso: string) => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "UTC" }) + " UTC";
const dayLabel = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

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

function bars(days: DaySummary[]) {
  return days
    .map((d) => {
      const tip = `${dayLabel(d.date)}|${d.uptime === null ? "No data" : pct(d.uptime)}|${d.incidents.join("; ")}`;
      return `<i class="${d.level}" data-t="${esc(tip)}"></i>`;
    })
    .join("");
}

function statusPage(s: StatusSummary) {
  const tone = s.state === "operational" ? "ok" : s.state === "down" ? "major" : s.state === "unknown" ? "none" : s.state === "maintenance" ? "maintenance" : "minor";
  const active = s.incidents.filter((i) => !i.resolved_at);
  const past = s.incidents.filter((i) => i.resolved_at);
  const incident = (i: StatusSummary["incidents"][number]) => `<div class="inc ${i.impact}"><div class="ih"><b>${esc(i.title)}</b><span>${IMPACT_LABEL[i.impact]} · ${i.components.map((c) => esc(COMPONENT_NAMES[c as keyof typeof COMPONENT_NAMES] ?? c)).join(", ")}</span></div>
<ol>${i.updates.map((u) => `<li><b>${STATUS_LABEL[u.status]}</b> <time>${when(u.at)}</time><p>${esc(u.body)}</p></li>`).join("")}</ol></div>`;
  return `<!doctype html><html lang="en"><head>${headCommon("Status · waba.cloud", `${s.headline}. Live status, 90-day uptime and incidents for waba.cloud.`)}
<meta http-equiv="refresh" content="60">
<link rel="alternate" type="text/markdown" href="/status.md">
<style>${BASE_CSS}
.st{max-width:860px;margin:0 auto;padding-top:64px}
.st h1{font-weight:600;font-size:44px;letter-spacing:-.045em;line-height:1.05;margin:0 0 28px;background:linear-gradient(180deg,var(--hl-grad));-webkit-background-clip:text;background-clip:text;color:transparent}
.banner{display:flex;align-items:center;gap:14px;padding:20px 22px;border-radius:16px;border:1px solid var(--line2);background:var(--bg1);margin-bottom:28px}
.banner b{font-size:18px;font-weight:600;letter-spacing:-.02em}.banner small{margin-left:auto;color:var(--muted);font-size:13px}
.dot{flex:none;width:12px;height:12px;border-radius:50%;background:var(--faint)}
.dot.ok{background:#22c55e;box-shadow:0 0 0 4px #22c55e30}.dot.minor{background:#f5a524;box-shadow:0 0 0 4px #f5a52430}.dot.major{background:#ef4444;box-shadow:0 0 0 4px #ef444430}.dot.maintenance{background:#60a5fa;box-shadow:0 0 0 4px #60a5fa30}
.comps{border:1px solid var(--line2);border-radius:16px;overflow:hidden}
.comp{padding:20px 22px;border-top:1px solid var(--line2)}.comp:first-child{border-top:0}
.comp.overall{background:var(--bg1)}
.ch{display:flex;align-items:baseline;gap:10px;margin-bottom:12px}.ch b{font-weight:500}.ch .d{color:var(--muted);font-size:13px}
.pill{margin-left:auto;font-size:13px;font-weight:500}.pill.operational{color:#16a34a}.pill.degraded{color:#d97706}.pill.down{color:#dc2626}.pill.maintenance{color:#2563eb}.pill.unknown{color:var(--muted)}
.bars{display:flex;gap:2px;height:34px}.bars i{flex:1;min-width:2px;border-radius:2px;background:var(--g0);cursor:default}
.bars i.ok{background:#22c55e}.bars i.minor{background:#f5a524}.bars i.major{background:#ef4444}.bars i.maintenance{background:#60a5fa}.bars i:hover{opacity:.7}
.bf{display:flex;justify-content:space-between;margin-top:8px;font-size:12px;color:var(--muted)}.bf span:nth-child(2){color:var(--ink2)}
.legend{display:flex;flex-wrap:wrap;gap:16px;margin:14px 2px 0;font-size:12px;color:var(--muted)}.legend span{display:inline-flex;align-items:center;gap:6px}.legend i{width:10px;height:10px;border-radius:2px;background:var(--g0)}
.legend i.ok{background:#22c55e}.legend i.minor{background:#f5a524}.legend i.major{background:#ef4444}.legend i.maintenance{background:#60a5fa}
.st h2{font-size:22px;letter-spacing:-.025em;font-weight:600;margin:56px 0 16px}
.inc{border:1px solid var(--line2);border-radius:14px;padding:18px 20px;margin-bottom:12px}.inc.major{border-left:3px solid #ef4444}.inc.minor{border-left:3px solid #f5a524}.inc.maintenance{border-left:3px solid #60a5fa}
.ih{display:flex;flex-wrap:wrap;gap:6px 12px;align-items:baseline}.ih span{color:var(--muted);font-size:13px}
.inc ol{list-style:none;margin:12px 0 0;padding:0;display:grid;gap:10px}.inc li{font-size:14px;color:var(--ink2)}.inc li time{color:var(--muted);font-size:12px;margin-left:6px}.inc li p{margin:2px 0 0}
.none{color:var(--muted)}
.note{margin-top:40px;color:var(--muted);font-size:13px;line-height:1.6}.note a{color:var(--ink2);text-decoration:underline;text-underline-offset:3px}
#tt{position:fixed;z-index:30;pointer-events:none;padding:8px 10px;border-radius:10px;background:var(--glass, var(--bg));border:1px solid var(--line2);font-size:12px;box-shadow:0 8px 24px -10px #0006;max-width:240px}#tt b{display:block;font-weight:500}#tt span{color:var(--muted)}
@media (max-width:700px){.bars i:nth-child(-n+60){display:none}.bf .d90{display:none}.bf .d30{display:inline}.banner small{display:none}}
.bf .d30{display:none}
</style></head><body>
${nav()}
<main class="wrap"><div class="st">
<h1>Status</h1>
<div class="banner"><i class="dot ${tone}"></i><b>${esc(s.headline)}</b>${s.updated_at ? `<small>Checked ${when(s.updated_at)}</small>` : ""}</div>
${active.length ? `<h2 style="margin-top:0">Active incidents</h2>${active.map(incident).join("")}<div style="height:28px"></div>` : ""}
<div class="comps">${s.components
    .map(
      (c) => `<div class="comp${c.id === "overall" ? " overall" : ""}"><div class="ch"><b>${esc(c.name)}</b>${c.detail ? `<span class="d">${esc(c.detail)}</span>` : ""}<span class="pill ${c.state}">${STATE_LABEL[c.state]}</span></div>
<div class="bars">${bars(c.days)}</div><div class="bf"><span><span class="d90">${HISTORY_DAYS} days ago</span><span class="d30">30 days ago</span></span><span>${pct(c.uptime)}</span><span>Today</span></div></div>`,
    )
    .join("")}</div>
<div class="legend"><span><i class="ok"></i>Operational</span><span><i class="minor"></i>Degraded or partial</span><span><i class="major"></i>Outage</span><span><i class="maintenance"></i>Maintenance</span><span><i></i>No data</span></div>
<h2>Past incidents</h2>
${past.length ? past.map(incident).join("") : `<p class="none">No incidents in the last ${HISTORY_DAYS} days.</p>`}
<p class="note">Each component is checked every minute from Google Cloud (asia-south1), through the same public endpoints you use: the API and MCP server, Meta's webhook endpoint and outbound webhook delivery, and the console sign-in. Uptime counts the checks that found a component working. Grey days are before checks began or when no checks ran. The same data is at <a href="/status.json">/status.json</a>. Questions: <a href="mailto:support@waba.cloud">support@waba.cloud</a>.</p>
</div></main>
${footer()}
<div id="tt" hidden></div>
<script>${NAV_JS}
const tt=document.getElementById('tt');document.querySelectorAll('.bars i').forEach(b=>{b.addEventListener('mouseenter',()=>{const [d,u,inc]=b.dataset.t.split('|');tt.innerHTML='<b>'+d+'</b><span>'+u+'</span>'+(inc?'<br><span>'+inc.replace(/</g,'&lt;')+'</span>':'');tt.hidden=false;const r=b.getBoundingClientRect();tt.style.left=Math.max(8,Math.min(innerWidth-250,r.left-100))+'px';tt.style.top=(r.top-tt.offsetHeight-8)+'px'});b.addEventListener('mouseleave',()=>tt.hidden=true)});
</script></body></html>`;
}

const wantsMarkdown = (req: Request) => req.query.format === "md" || (!!req.get("accept") && req.accepts(["text/html", "text/markdown", "text/plain"]) !== "text/html");

export function mountStatus(app: Express, ctx: Ctx) {
  // A short cache keeps a traffic spike on the status page from becoming database load.
  let cache: { at: number; data: StatusSummary } | null = null;
  const summary = async () => {
    if (cache && Date.now() - cache.at < 20_000) return cache.data;
    const data = await statusSummary(ctx);
    cache = { at: Date.now(), data };
    return data;
  };
  const fail = (e: unknown) => ctx.log.error({ err: e }, "status page failed");
  app.get("/status.json", async (_req, res) => {
    try {
      res.set("cache-control", "public, max-age=30").set("access-control-allow-origin", "*").json(await summary());
    } catch (e) {
      fail(e);
      res.status(503).json({ error: { code: "unavailable", message: "Status is unavailable right now." } });
    }
  });
  app.get("/status.md", async (_req, res) => {
    try {
      res.type("text/markdown; charset=utf-8").set("cache-control", "public, max-age=30").send(statusMarkdown(await summary()));
    } catch (e) {
      fail(e);
      res.status(503).type("text/plain").send("Status is unavailable right now.");
    }
  });
  app.get("/status", async (req, res) => {
    res.vary("Accept");
    try {
      const s = await summary();
      res.set("cache-control", "public, max-age=30");
      if (wantsMarkdown(req)) return void res.type("text/markdown; charset=utf-8").send(statusMarkdown(s));
      res.type("html").send(statusPage(s));
    } catch (e) {
      fail(e);
      res.status(503).type("text/plain").send("Status is unavailable right now. Email support@waba.cloud.");
    }
  });
}
