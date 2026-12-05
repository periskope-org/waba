/**
 * Ported verbatim from the server-rendered site (site-v2). Shared look for every public page (marketing site, docs, sign-in, console, OAuth and onboarding pages):
 * Geist, the mark, light/dark tokens, and the theme toggle.
 *
 * Theme: follows the OS by default. The toggle stores "light" or "dark" in localStorage and sets
 * <html data-theme>, which overrides the media query. THEME_HEAD runs before first paint so there is no flash.
 */

export const esc = (s: unknown) =>
  String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

export const REPO = "https://github.com/periskope-org/waba";

export const FONTS = `<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Geist:wght@400;500;600;700&family=Geist+Mono:wght@400;500&display=swap" rel="stylesheet">`;

/** The mark: the colour app icon (white WhatsApp-style bubble with a cloud, on green), rounded like an app icon. */
export const MARK = `<img class="mark" src="/brand/mark.png" alt="" width="28" height="28" decoding="async">`;

export const FAVICON = `<link rel="icon" href="/favicon.ico" sizes="48x48"><link rel="icon" type="image/png" sizes="32x32" href="/brand/favicon-32.png"><link rel="apple-touch-icon" href="/apple-touch-icon.png">`;

const DARK = `color-scheme:dark;--bg:#000;--bg1:#0a0a0a;--bg2:#111;--card:#0a0a0a;--card2:#050505;--ink:#ededed;--ink2:#a1a1a1;--muted:#707070;--line:#1a1a1a;--line2:#262626;--line3:#3d3d3d;
--green:#25d366;--green2:#7ef0a8;--green-ink:#7ef0a8;--green-bg:#25d36618;--nav-bg:rgba(0,0,0,.65);--btn-bg:linear-gradient(#ffffff0d,#ffffff05);--btn-hover:#ffffff12;--solid:#ededed;--solid-ink:#000;--solid-hover:#fff;
--warn:#f5a524;--warn-bg:#f5a52418;--bad:#f87171;--bad-bg:#f8717118;--shadow:0 1px 0 #ffffff08 inset,0 20px 40px -20px #000;--hl-grad:#fff 40%,#8a8a8a`;
const LIGHT = `color-scheme:light;--bg:#fff;--bg1:#fafafa;--bg2:#f2f2f2;--card:#fff;--card2:#fafafa;--ink:#171717;--ink2:#525252;--muted:#7a7a7a;--line:#ececec;--line2:#e2e2e2;--line3:#c9c9c9;
--green:#16a34a;--green2:#15803d;--green-ink:#15803d;--green-bg:#16a34a14;--nav-bg:rgba(255,255,255,.75);--btn-bg:linear-gradient(#fff,#fafafa);--btn-hover:#f4f4f4;--solid:#171717;--solid-ink:#fff;--solid-hover:#000;
--warn:#b45309;--warn-bg:#f59e0b1a;--bad:#dc2626;--bad-bg:#ef44441a;--shadow:0 1px 2px #0000000a,0 12px 32px -16px #00000024;--hl-grad:#171717 40%,#6b6b6b`;

/** Tokens and the few base rules every page shares. */
export const THEME_CSS = `
:root{${DARK}}
@media (prefers-color-scheme:light){:root:not([data-theme="dark"]){${LIGHT}}}
:root[data-theme="light"]{${LIGHT}}
:root[data-theme="dark"]{${DARK}}
*{box-sizing:border-box}html{background:var(--bg)}
html,body{overflow-x:clip}
body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.6 Geist,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}
a{color:inherit;text-decoration:none}button,input,select,textarea{font:inherit;color:inherit}button{cursor:pointer}
code,pre,.mono{font-family:"Geist Mono",ui-monospace,SFMono-Regular,Menlo,monospace}
:focus-visible{outline:2px solid var(--green);outline-offset:2px;border-radius:8px}
.brand{display:inline-flex;align-items:center;gap:10px;font-weight:600;font-size:16px;letter-spacing:-.02em}
.mark{display:block;flex:none;border-radius:26%}.brand .mark{width:28px;height:28px;box-shadow:0 0 18px -4px #25d36655}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:9px;height:38px;padding:0 16px;border-radius:10px;font-weight:500;font-size:14px;white-space:nowrap;border:1px solid var(--line2);background:var(--btn-bg);color:var(--ink);transition:border-color .15s,background .15s}
.btn:hover{border-color:var(--line3);background:var(--btn-hover)}
.btn.light,.btn.solid{background:var(--solid);color:var(--solid-ink);border-color:var(--solid)}.btn.light:hover,.btn.solid:hover{background:var(--solid-hover)}
.btn.ghost{border-color:transparent;background:none;color:var(--ink2)}.btn.ghost:hover{color:var(--ink)}
.btn.danger{color:var(--bad)}.btn.danger:hover{border-color:var(--bad)}
.btn.lg{height:46px;padding:0 22px;font-size:15px;border-radius:12px}
.btn.sm{height:30px;padding:0 10px;font-size:13px;border-radius:8px}
.btn svg{width:18px;height:18px;flex:none}
.btn[disabled]{opacity:.5;pointer-events:none}
.tt{display:inline-grid;place-items:center;width:36px;height:36px;border-radius:10px;border:1px solid transparent;background:none;color:var(--ink2)}
.tt:hover{color:var(--ink);border-color:var(--line2)}.tt svg{width:17px;height:17px}
.tt .sun{display:none}:root[data-theme="light"] .tt .sun{display:block}:root[data-theme="light"] .tt .moon{display:none}
@media (prefers-color-scheme:light){:root:not([data-theme="dark"]) .tt .sun{display:block}:root:not([data-theme="dark"]) .tt .moon{display:none}}`;

/** In <head>, before any CSS: apply the saved choice before first paint. */
export const THEME_HEAD = `<script>try{var t=localStorage.getItem("theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}</script>`;

/** The sun/moon toggle button. Include THEME_JS once on the page. */
export const THEME_TOGGLE = `<button class="tt" type="button" data-theme-toggle aria-label="Switch between light and dark mode" title="Light / dark">
<svg class="moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>
<svg class="sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg></button>`;

export const THEME_JS = `document.querySelectorAll('[data-theme-toggle]').forEach(function(b){b.addEventListener('click',function(){var r=document.documentElement;var cur=r.dataset.theme||(matchMedia('(prefers-color-scheme: light)').matches?'light':'dark');var next=cur==='light'?'dark':'light';r.dataset.theme=next;try{localStorage.setItem('theme',next)}catch(e){}window.dispatchEvent(new CustomEvent('themechange',{detail:next}))})});`;

/** Current theme from page JS (for canvas drawing): "light" | "dark". */
export const THEME_IS_LIGHT_JS = `function isLight(){var t=document.documentElement.dataset.theme;return t?t==='light':matchMedia('(prefers-color-scheme: light)').matches}`;

/** <head> contents every page shares. */
export const headCommon = (title: string, description?: string) => `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>${description ? `\n<meta name="description" content="${esc(description)}">` : ""}
${THEME_HEAD}
<meta name="theme-color" media="(prefers-color-scheme: dark)" content="#000"><meta name="theme-color" media="(prefers-color-scheme: light)" content="#fff">
${FAVICON}
${FONTS}`;

/** The Google "G", for Continue with Google. */
export const GOOGLE = `<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>`;

/** Newsreader, the serif for titles (the console uses it for page titles too). */
export const SERIF = `<link href="https://fonts.googleapis.com/css2?family=Newsreader:opsz,wght@6..72,400&display=swap" rel="stylesheet">`;
