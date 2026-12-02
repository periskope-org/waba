/** Layout and components for the console (/login, /app/*). Server-rendered; tiny bits of JS. */
import { esc, headCommon, MARK, THEME_CSS, THEME_JS, THEME_TOGGLE } from "../theme.js";
import type { WebUser } from "../../core/sessions.js";

export { esc };

// Icons: 24px stroke paths (lucide-style).
const ICON_PATHS: Record<string, string> = {
  home: `<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V20h5v-6h4v6h5V9.5"/>`,
  logs: `<path d="M4 6h16M4 12h16M4 18h10"/>`,
  webhooks: `<path d="M9.5 8.5a3.5 3.5 0 1 1 5 3.2l2.6 4.6"/><path d="M6 16.5a3.5 3.5 0 1 0 5.4 2.9h5.2"/><path d="M17.5 13a3.5 3.5 0 1 1-2.4 6"/>`,
  api: `<path d="m8 8-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14"/>`,
  team: `<circle cx="9" cy="8" r="3.2"/><path d="M3 19.5c.6-3.2 3-5 6-5s5.4 1.8 6 5"/><path d="M16 5.2a3 3 0 0 1 0 5.6M18.5 14.8c1.3.8 2.2 2.4 2.5 4.7"/>`,
  account: `<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>`,
  docs: `<path d="M6 3h9l4 4v14H6z"/><path d="M14 3v5h5M9 13h7M9 17h5"/>`,
  out: `<path d="M15 4h4v16h-4M10 16l4-4-4-4M14 12H4"/>`,
  phone: `<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>`,
  arrowIn: `<path d="M17 7 7 17M7 9v8h8"/>`,
  arrowOut: `<path d="M7 17 17 7M9 7h8v8"/>`,
  chevron: `<path d="m8 10 4 4 4-4"/>`,
  check: `<path d="m5 12.5 4.5 4.5L19 7.5"/>`,
  copy: `<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>`,
  plus: `<path d="M12 5v14M5 12h14"/>`,
  shield: `<path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6z"/>`,
  spark: `<path d="M12 3v4M12 17v4M3 12h4M17 12h4M5.6 5.6l2.8 2.8M15.6 15.6l2.8 2.8M5.6 18.4l2.8-2.8M15.6 8.4l2.8-2.8"/>`,
  menu: `<path d="M4 7h16M4 12h16M4 17h16"/>`,
  broadcast: `<path d="M4 10v4a1 1 0 0 0 1 1h2l5 4V5L7 9H5a1 1 0 0 0-1 1z"/><path d="M16 8.5a5 5 0 0 1 0 7M18.8 6a8.5 8.5 0 0 1 0 12"/>`,
  ban: `<circle cx="12" cy="12" r="8.5"/><path d="m6 6 12 12"/>`,
  circle: `<circle cx="12" cy="12" r="8"/>`,
  clock: `<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>`,
  skip: `<circle cx="12" cy="12" r="8.5"/><path d="M8.5 12h7"/>`,
  alert: `<path d="M12 4 2.5 20h19z"/><path d="M12 10v4.5M12 17.2v.1"/>`,
};
export const icon = (name: keyof typeof ICON_PATHS | string, cls = "i") =>
  `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name] ?? ""}</svg>`;

export type Tone = "ok" | "warn" | "bad" | "info" | "muted";
export const badge = (text: string, tone: Tone = "muted", dot = true) => `<span class="badge ${tone}">${dot ? "<i></i>" : ""}${esc(text)}</span>`;

export function ago(d: Date | string | null | undefined, now = new Date()): string {
  if (!d) return "—";
  const t = typeof d === "string" ? new Date(d) : d;
  const s = Math.round((now.getTime() - t.getTime()) / 1000);
  if (s < 45) return "just now";
  if (s < 3600) return `${Math.round(s / 60)}m ago`;
  if (s < 86400) return `${Math.round(s / 3600)}h ago`;
  if (s < 30 * 86400) return `${Math.round(s / 86400)}d ago`;
  return t.toISOString().slice(0, 10);
}
export const when = (d: Date | string | null | undefined, now?: Date) =>
  d ? `<time datetime="${esc(new Date(d).toISOString())}" title="${esc(new Date(d).toISOString().replace("T", " ").slice(0, 19))} UTC">${ago(d, now)}</time>` : "—";

export const json = (v: unknown) => `<pre class="json">${esc(JSON.stringify(v, null, 2))}</pre>`;

export const csrfField = (token: string) => `<input type="hidden" name="_csrf" value="${esc(token)}">`;

/** A one-button POST form (for actions in tables). */
export const actionForm = (action: string, label: string, csrf: string, opts: { cls?: string; confirm?: string; fields?: Record<string, string> } = {}) =>
  `<form method="post" action="${esc(action)}" class="inline"${opts.confirm ? ` data-confirm="${esc(opts.confirm)}"` : ""}>${csrfField(csrf)}${Object.entries(opts.fields ?? {})
    .map(([k, v]) => `<input type="hidden" name="${esc(k)}" value="${esc(v)}">`)
    .join("")}<button class="btn sm ${opts.cls ?? ""}">${esc(label)}</button></form>`;

export const empty = (title: string, body: string, action = "") =>
  `<div class="empty"><div class="empty-t">${esc(title)}</div><p>${body}</p>${action}</div>`;

export const copyable = (value: string, label = "Copy") =>
  `<div class="copyrow"><code>${esc(value)}</code><button type="button" class="btn sm" data-copy="${esc(value)}">${icon("copy")}${esc(label)}</button></div>`;

export interface Flash {
  tone: "ok" | "bad" | "warn";
  text: string;
  /** A secret shown exactly once (new API key, webhook signing secret). */
  secret?: { label: string; value: string };
}

export const flashHtml = (f?: Flash) =>
  !f
    ? ""
    : `<div class="flash ${f.tone}" role="status">${icon(f.tone === "ok" ? "check" : "alert")}<div><div>${esc(f.text)}</div>${
        f.secret ? `<div class="secret"><div class="secret-l">${esc(f.secret.label)} — copy it now, it won't be shown again.</div>${copyable(f.secret.value)}</div>` : ""
      }</div></div>`;

const CSS = `
.shell{display:grid;grid-template-columns:240px minmax(0,1fr);min-height:100vh}
.side{position:sticky;top:0;height:100vh;display:flex;flex-direction:column;gap:6px;padding:16px 12px;border-right:1px solid var(--line);background:var(--bg1)}
.side .brand{padding:6px 8px 12px}
.ws{position:relative;margin:0 0 10px}
.ws summary{list-style:none;display:flex;align-items:center;gap:10px;padding:8px 10px;border:1px solid var(--line2);border-radius:10px;cursor:pointer;background:var(--card)}
.ws summary::-webkit-details-marker{display:none}.ws summary:hover{border-color:var(--line3)}
.ws .av{flex:none;width:24px;height:24px;border-radius:7px;display:grid;place-items:center;font-size:12px;font-weight:600;background:var(--green-bg);color:var(--green-ink)}
.ws .nm{flex:1;min-width:0;font-size:14px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.ws .i{width:16px;height:16px;color:var(--muted)}
.ws .menu{position:absolute;left:0;right:0;top:calc(100% + 6px);z-index:30;background:var(--card);border:1px solid var(--line2);border-radius:12px;padding:6px;box-shadow:var(--shadow)}
.ws .menu button{display:flex;width:100%;align-items:center;gap:10px;padding:8px;border:0;border-radius:8px;background:none;text-align:left;font-size:14px}
.ws .menu button:hover{background:var(--bg2)}.ws .menu .cur{color:var(--green-ink)}
.ws .menu .lbl{font-size:12px;color:var(--muted);padding:6px 8px 4px}
.nav a{display:flex;align-items:center;gap:10px;padding:8px 10px;border-radius:8px;font-size:14px;color:var(--ink2);font-weight:450}
.nav a:hover{background:var(--bg2);color:var(--ink)}
.nav a.on{background:var(--bg2);color:var(--ink);font-weight:500}
.nav a.on .i{color:var(--green)}
.i{width:18px;height:18px;flex:none}
.side .foot{margin-top:auto;display:grid;gap:4px;border-top:1px solid var(--line);padding-top:10px}
.side .me{display:flex;align-items:center;gap:8px;padding:6px 8px;font-size:13px;color:var(--muted)}
.side .me span{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.side .me form{margin:0}.side .me button{border:0;background:none;color:var(--muted);padding:4px;border-radius:6px;display:grid}.side .me button:hover{color:var(--ink)}
.topbar{display:none}
.main{min-width:0;padding:28px 40px 80px}
.page{max-width:1180px;margin:0 auto}
.ph{display:flex;align-items:flex-end;justify-content:space-between;gap:16px;flex-wrap:wrap;margin:6px 0 24px}
.ph h1{margin:0;font-size:26px;font-weight:600;letter-spacing:-.03em}
.ph p{margin:4px 0 0;color:var(--ink2);font-size:14px}
.ph .acts{display:flex;gap:8px;flex-wrap:wrap}
.crumbs{font-size:13px;color:var(--muted);margin-bottom:6px}.crumbs a:hover{color:var(--ink)}
.card{background:var(--card);border:1px solid var(--line2);border-radius:14px}
.card>.hd{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:16px 18px;border-bottom:1px solid var(--line)}
.card>.hd h2{margin:0;font-size:15px;font-weight:600;letter-spacing:-.01em}.card>.hd p{margin:2px 0 0;font-size:13px;color:var(--muted)}
.card>.bd{padding:18px}
.card+.card,.stack>*+*{margin-top:16px}
.grid>*{margin-top:0!important}
h2.sec{font-size:15px;font-weight:600;margin:28px 0 12px;letter-spacing:-.01em}
.grid{display:grid;gap:16px}
.g2{grid-template-columns:repeat(2,minmax(0,1fr))}.g3{grid-template-columns:repeat(3,minmax(0,1fr))}.g4{grid-template-columns:repeat(4,minmax(0,1fr))}
.home{display:grid;grid-template-columns:minmax(0,1fr) 380px;gap:24px;align-items:start}
.sticky{position:sticky;top:24px}
.badge{display:inline-flex;align-items:center;gap:6px;height:22px;padding:0 8px;border-radius:999px;font-size:12px;font-weight:500;white-space:nowrap;border:1px solid var(--line2);color:var(--ink2);background:var(--bg1)}
.badge i{width:6px;height:6px;border-radius:50%;background:currentColor}
.badge.ok{color:var(--green-ink);background:var(--green-bg);border-color:transparent}
.badge.warn{color:var(--warn);background:var(--warn-bg);border-color:transparent}
.badge.bad{color:var(--bad);background:var(--bad-bg);border-color:transparent}
.badge.info{color:var(--ink);background:var(--bg2);border-color:transparent}
.stat{padding:16px 18px}.stat .k{font-size:12.5px;color:var(--muted)}.stat .v{font-size:22px;font-weight:600;letter-spacing:-.02em;margin-top:4px}.stat .s{font-size:12.5px;color:var(--ink2);margin-top:2px}
.num{display:block;padding:18px;transition:border-color .15s,transform .15s}.num:hover{border-color:var(--line3)}
.num .top{display:flex;align-items:flex-start;gap:12px}
.num .ph-ic{flex:none;width:38px;height:38px;border-radius:10px;display:grid;place-items:center;background:var(--green-bg);color:var(--green-ink)}
.num .t1{font-weight:600;font-size:16px;letter-spacing:-.01em}.num .t2{font-size:13px;color:var(--ink2)}
.num .bdg{display:flex;gap:6px;flex-wrap:wrap;margin-left:auto;justify-content:flex-end}
.num .mets{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:8px;margin-top:16px;padding-top:14px;border-top:1px solid var(--line)}
.num .mets div{font-size:12px;color:var(--muted)}.num .mets b{display:block;font-size:15px;color:var(--ink);font-weight:600;margin-top:2px}
.alert{display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border-radius:10px;font-size:13px;margin-top:12px}
.alert.bad{background:var(--bad-bg);color:var(--bad)}.alert.warn{background:var(--warn-bg);color:var(--warn)}.alert .i{width:16px;height:16px;margin-top:2px}
.tbl{width:100%;border-collapse:collapse;font-size:13.5px}
.tbl th{text-align:left;font-weight:500;font-size:12.5px;color:var(--muted);padding:10px 14px;border-bottom:1px solid var(--line);white-space:nowrap}
.tbl td{padding:11px 14px;border-bottom:1px solid var(--line);vertical-align:middle}
.tbl tr:last-child td{border-bottom:0}
.tbl tr.link{cursor:pointer}.tbl tr.link:hover td{background:var(--bg1)}
.tbl .mono,.mono{font-size:12.5px}
.tbl .clip{max-width:320px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.tbl .r{text-align:right}
.muted{color:var(--muted)}.ink2{color:var(--ink2)}.small{font-size:12.5px}
.tabs{display:flex;gap:4px;border-bottom:1px solid var(--line);margin:0 0 16px;flex-wrap:wrap}
.tabs a{padding:9px 12px;font-size:14px;color:var(--ink2);border-bottom:2px solid transparent;margin-bottom:-1px}
.tabs a:hover{color:var(--ink)}.tabs a.on{color:var(--ink);border-color:var(--ink);font-weight:500}
.filters{display:flex;gap:8px;flex-wrap:wrap;margin:0 0 14px}
.filters select,.filters input{height:34px;border:1px solid var(--line2);border-radius:9px;background:var(--card);padding:0 10px;font-size:13px;min-width:0}
.field{display:grid;gap:6px;margin:0 0 14px}.field>span{font-size:13px;font-weight:500}.field small{color:var(--muted);font-size:12.5px}
.input,.field input:not([type=checkbox]),.field select,.field textarea{width:100%;height:38px;border:1px solid var(--line2);border-radius:10px;background:var(--card);padding:0 12px;font-size:14px}
.field textarea{height:auto;padding:10px 12px;resize:vertical}
.input:focus,.field input:focus,.field select:focus,textarea:focus{outline:none;border-color:var(--green);box-shadow:0 0 0 3px var(--green-bg)}
.row{display:flex;gap:10px;align-items:center;flex-wrap:wrap}
.checks{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:6px 14px;font-size:13px}
.checks label{display:flex;gap:8px;align-items:flex-start}.checks input{flex:none;width:15px;height:15px;margin:3px 0 0;accent-color:var(--green)}
form.inline{display:inline}
.flash{display:flex;gap:10px;align-items:flex-start;padding:12px 14px;border-radius:12px;margin:0 0 18px;font-size:14px;border:1px solid var(--line2);background:var(--card)}
.flash.ok .i{color:var(--green)}.flash.bad{border-color:var(--bad)}.flash.bad .i{color:var(--bad)}.flash.warn .i{color:var(--warn)}
.flash>div{flex:1;min-width:0}
.secret{margin-top:10px}.secret-l{font-size:12.5px;color:var(--muted);margin-bottom:6px}
.copyrow{display:flex;gap:8px;align-items:center;border:1px solid var(--line2);background:var(--bg1);border-radius:10px;padding:6px 6px 6px 12px}
.copyrow code{flex:1;min-width:0;font-size:12.5px;overflow-wrap:anywhere}
.copyrow .btn .i,.btn .i{width:15px;height:15px}
pre.json{margin:0;padding:14px;background:var(--bg1);border:1px solid var(--line);border-radius:10px;font-size:12px;line-height:1.55;white-space:pre-wrap;overflow-wrap:anywhere;max-height:520px;overflow-y:auto}
.empty{padding:40px 20px;text-align:center}.empty-t{font-weight:600;font-size:15px}.empty p{color:var(--ink2);font-size:14px;max-width:440px;margin:6px auto 16px}
.kv{display:grid;grid-template-columns:160px minmax(0,1fr);gap:10px 16px;font-size:14px;margin:0}
.kv dt{color:var(--muted)}.kv dd{margin:0;min-width:0;overflow-wrap:anywhere}
.checklist{list-style:none;margin:0;padding:0}.checklist li{display:flex;gap:12px;align-items:flex-start;padding:12px 18px;border-top:1px solid var(--line)}.checklist li:first-child{border-top:0}
.checklist .ic{flex:none;width:22px;height:22px;border-radius:99px;display:grid;place-items:center;margin-top:1px;color:var(--muted)}.checklist .ic .i{width:18px;height:18px}
.checklist li.done .ic{background:var(--green-bg);color:var(--green-ink)}.checklist li.done .ic .i{width:14px;height:14px}
.checklist li.waiting .ic{color:var(--warn)}.checklist li.next{background:var(--bg1)}
.checklist .t{font-size:14px;font-weight:550}.checklist li.done .t,.checklist li.skipped .t,.checklist li.not_needed .t{color:var(--muted);font-weight:450}
.checklist .how{font-size:13px;color:var(--ink2);margin-top:4px;line-height:1.5}.checklist .who{margin-left:auto;flex:none}
.meter{height:6px;border-radius:99px;background:var(--bg2);overflow:hidden;margin-top:8px}.meter i{display:block;height:100%;background:var(--green);border-radius:99px}
.meter.warn i{background:var(--warn)}.meter.bad i{background:var(--bad)}
.more{display:flex;justify-content:center;padding:14px}
.launch textarea{width:100%;min-height:110px;border:1px solid var(--line2);border-radius:12px;background:var(--bg1);padding:12px;font-size:14px;line-height:1.5;resize:vertical}
.chips{display:flex;flex-direction:column;gap:6px;margin:12px 0 14px}
.chip{display:flex;gap:8px;align-items:flex-start;text-align:left;width:100%;padding:8px 10px;border:1px solid var(--line);border-radius:10px;background:none;font-size:13px;color:var(--ink2)}
.chip:hover{border-color:var(--line3);color:var(--ink)}.chip .i{width:15px;height:15px;margin-top:2px;color:var(--green)}
.chip.hot{border-color:color-mix(in srgb,var(--warn) 40%,transparent)}.chip.hot .i{color:var(--warn)}
.opens{display:grid;gap:8px}.opens .btn{justify-content:flex-start;height:40px}
.opens .btn svg{width:17px;height:17px}
.hint{font-size:12.5px;color:var(--muted);margin:12px 0 0}
.auth{min-height:100vh;display:grid;place-items:center;padding:24px 16px;background:radial-gradient(60% 40% at 50% 0%,var(--green-bg),transparent 70%),var(--bg)}
.auth .box{width:100%;max-width:400px}
.auth .card{padding:28px}
.auth h1{font-size:22px;letter-spacing:-.02em;margin:18px 0 6px}.auth .sub{color:var(--ink2);font-size:14px;margin:0 0 22px}
.auth .or{display:flex;align-items:center;gap:12px;color:var(--muted);font-size:12px;margin:16px 0}.auth .or::before,.auth .or::after{content:"";flex:1;height:1px;background:var(--line2)}
.auth .btn.full{width:100%;height:42px}
.auth .err{color:var(--bad);font-size:13px;margin:10px 0 0}
.auth .fine{color:var(--muted);font-size:12.5px;text-align:center;margin:18px 0 0}.auth .fine a{text-decoration:underline;text-underline-offset:2px}
.auth .tt{position:fixed;top:14px;right:14px}
.otp{letter-spacing:.5em;text-align:center;font-size:20px!important;height:48px!important;font-family:"Geist Mono",monospace}
@media (max-width:1100px){.home{grid-template-columns:1fr}.sticky{position:static}.g4{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media (max-width:860px){
.shell{grid-template-columns:1fr}
.side{display:none}
.topbar{display:flex;align-items:center;gap:10px;position:sticky;top:0;z-index:20;padding:10px 16px;background:var(--nav-bg);backdrop-filter:blur(12px);-webkit-backdrop-filter:blur(12px);border-bottom:1px solid var(--line)}
.topbar .brand{margin-right:auto}
.topbar details{position:static}.topbar summary{list-style:none}.topbar summary::-webkit-details-marker{display:none}
.topbar .drop{position:absolute;left:0;right:0;top:100%;background:var(--bg);border-bottom:1px solid var(--line);padding:10px 16px 16px;display:grid;gap:4px}
.main{padding:20px 16px 60px}
.g2,.g3{grid-template-columns:1fr}
.num .mets{grid-template-columns:repeat(2,minmax(0,1fr))}
.tbl .opt{display:none}
.tbl .clip{max-width:160px}
.kv{grid-template-columns:1fr}.kv dt{margin-top:6px}
}
@media (max-width:520px){.g4{grid-template-columns:1fr 1fr}.tbl th,.tbl td{padding:10px 10px}}
`;

const NAV = [
  ["home", "/app", "Home"],
  ["logs", "/app/logs", "Logs"],
  ["broadcast", "/app/broadcasts", "Broadcasts"],
  ["ban", "/app/do-not-contact", "Do not contact"],
  ["webhooks", "/app/webhooks", "Webhooks"],
  ["api", "/app/api", "API"],
  ["team", "/app/team", "Team"],
  ["account", "/app/account", "Account"],
] as const;

const JS = `
${THEME_JS}
document.querySelectorAll('[data-copy]').forEach(function(b){b.addEventListener('click',function(){var v=b.getAttribute('data-copy');var orig=b.innerHTML;navigator.clipboard.writeText(v).then(function(){b.textContent='Copied';setTimeout(function(){b.innerHTML=orig},1400)})})});
document.querySelectorAll('form[data-confirm]').forEach(function(f){f.addEventListener('submit',function(e){var b=f.querySelector('button');if(!f.dataset.armed){e.preventDefault();f.dataset.armed='1';var t=b.textContent;b.textContent=f.dataset.confirm;b.classList.add('danger');setTimeout(function(){delete f.dataset.armed;b.textContent=t;b.classList.remove('danger')},4000)}})});
document.querySelectorAll('tr[data-href]').forEach(function(r){r.addEventListener('click',function(e){if(e.target.closest('a,button,form,input,select'))return;location.href=r.dataset.href})});
document.querySelectorAll('details.ws,details.navdrop').forEach(function(d){document.addEventListener('click',function(e){if(d.open&&!d.contains(e.target))d.open=false})});
document.querySelectorAll('form[data-autosubmit] select').forEach(function(s){s.addEventListener('change',function(){s.form.submit()})});
`;

export interface Workspace {
  id: string;
  name: string;
  role: string;
}

export function appLayout(o: { title: string; active: string; user: WebUser; csrf: string; workspaces: Workspace[]; body: string; flash?: Flash; scripts?: string }) {
  const initials = (o.user.accountName.trim()[0] ?? "W").toUpperCase();
  const navLinks = NAV.map(([ic, href, label]) => `<a href="${href}" class="${o.active === ic ? "on" : ""}">${icon(ic)}${label}</a>`).join("");
  const wsMenu = `<details class="ws"><summary><span class="av">${esc(initials)}</span><span class="nm">${esc(o.user.accountName)}</span>${icon("chevron")}</summary>
<div class="menu"><div class="lbl">Workspaces</div>${o.workspaces
    .map(
      (w) =>
        `<form method="post" action="/app/switch">${csrfField(o.csrf)}<input type="hidden" name="account" value="${esc(w.id)}"><button class="${w.id === o.user.accountId ? "cur" : ""}">${w.id === o.user.accountId ? icon("check") : `<span style="width:18px"></span>`}<span>${esc(w.name)}</span><span class="muted small" style="margin-left:auto">${esc(w.role)}</span></button></form>`,
    )
    .join("")}</div></details>`;
  const signOut = `<form method="post" action="/logout">${csrfField(o.csrf)}<button title="Sign out" aria-label="Sign out">${icon("out")}</button></form>`;
  return `<!doctype html><html lang="en"><head>${headCommon(`${o.title} · waba.cloud`)}
<meta name="robots" content="noindex">
<style>${THEME_CSS}${CSS}</style></head><body>
<div class="shell">
<aside class="side">
<a class="brand" href="/app">${MARK}waba.cloud</a>
${wsMenu}
<nav class="nav">${navLinks}</nav>
<div class="foot">
<div class="nav"><a href="/setup" target="_blank" rel="noopener">${icon("docs")}Docs</a></div>
<div class="me"><span title="${esc(o.user.email)}">${esc(o.user.email)}</span>${THEME_TOGGLE}${signOut}</div>
</div>
</aside>
<header class="topbar"><a class="brand" href="/app">${MARK.replace(/wg/g, "wg-top")}waba.cloud</a>${THEME_TOGGLE}
<details class="navdrop"><summary class="tt" aria-label="Menu">${icon("menu")}</summary><div class="drop">${wsMenu}<nav class="nav">${navLinks}<a href="/setup">${icon("docs")}Docs</a></nav><div class="me side-me" style="display:flex;align-items:center;gap:8px;font-size:13px;color:var(--muted);padding:8px 10px"><span style="flex:1">${esc(o.user.email)}</span>${signOut}</div></div></details>
</header>
<main class="main"><div class="page">${flashHtml(o.flash)}${o.body}</div></main>
</div>
<script>${JS}${o.scripts ?? ""}</script>
</body></html>`;
}

export function authLayout(title: string, inner: string) {
  return `<!doctype html><html lang="en"><head>${headCommon(`${title} · waba.cloud`)}
<style>${THEME_CSS}${CSS}</style></head><body>
<div class="auth">${THEME_TOGGLE}<div class="box"><div class="card">
<a class="brand" href="/">${MARK}waba.cloud</a>
${inner}
</div><p class="fine">By continuing you agree to the <a href="/terms">Terms</a> and <a href="/privacy">Privacy Policy</a>.</p></div></div>
<script>${THEME_JS}</script>
</body></html>`;
}

export const pageHead = (title: string, sub = "", acts = "", crumbs = "") =>
  `${crumbs ? `<div class="crumbs">${crumbs}</div>` : ""}<div class="ph"><div><h1>${esc(title)}</h1>${sub ? `<p>${sub}</p>` : ""}</div>${acts ? `<div class="acts">${acts}</div>` : ""}</div>`;
