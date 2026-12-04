/**
 * Sign-in pages (/login, /login/link/<token>), ported from the server-rendered site (site-v2): same look.
 * The forms now sign in through the JSON endpoints (/login/email.json, /login/code.json) instead of
 * posting form pages.
 */
import { LOGOS } from "./logos";
import { esc, headCommon, MARK, THEME_CSS, THEME_JS, THEME_TOGGLE } from "./theme";

const CSS = `
.field{display:grid;gap:6px;margin:0 0 14px}.field>span{font-size:13px;font-weight:500}.field small{color:var(--muted);font-size:12.5px}
.field input{width:100%;height:44px;border:1px solid var(--line2);border-radius:12px;background:var(--card);padding:0 14px;font-size:15px;color:var(--ink);transition:border-color .15s,box-shadow .15s}
.field input::placeholder{color:var(--muted)}
.field input:focus{outline:none;border-color:var(--green);box-shadow:0 0 0 4px var(--green-bg)}
.auth{min-height:100vh;display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1.05fr);background:var(--bg)}
.auth .side{display:flex;flex-direction:column;padding:28px clamp(20px,5vw,56px)}
.auth .top{display:flex;align-items:center;justify-content:space-between}
.auth .brand{display:inline-flex;align-items:center;gap:10px;font-weight:600;font-size:15px;letter-spacing:-.01em}
.auth .box{width:100%;max-width:380px;margin:auto;padding:48px 0}
.auth h1{font:400 34px/1.15 Newsreader,Georgia,serif;letter-spacing:-.02em;margin:0 0 10px}
.auth .sub{color:var(--ink2);font-size:15px;margin:0 0 32px}
.auth .google{width:100%;height:48px;border-radius:12px;font-size:15px;font-weight:500;gap:12px;background:var(--card);border:1px solid var(--line2);box-shadow:0 1px 2px #0000000d}
.auth .google:hover{border-color:var(--line3);background:var(--bg1);box-shadow:0 2px 8px #00000014}
.auth .google svg{width:20px;height:20px}
.auth .or{display:flex;align-items:center;gap:14px;color:var(--muted);font-size:12px;text-transform:uppercase;letter-spacing:.08em;margin:24px 0}.auth .or::before,.auth .or::after{content:"";flex:1;height:1px;background:var(--line2)}
.auth .btn.full{width:100%;height:46px;border-radius:12px;font-size:15px}
.auth .err{color:var(--bad);font-size:13px;margin:10px 0 0}
.auth .fine{color:var(--muted);font-size:12.5px;margin:28px 0 0}.auth .fine a{text-decoration:underline;text-underline-offset:2px}
.auth .back{color:var(--ink2);font-size:13.5px;text-decoration:underline;text-underline-offset:3px}
.otp{letter-spacing:.5em;text-align:center;font-size:22px!important;height:54px!important;font-family:"Geist Mono",monospace}
.auth [hidden]{display:none!important}
.art{position:relative;overflow:hidden;margin:12px;border-radius:24px;padding:clamp(32px,4vw,56px);display:flex;flex-direction:column;justify-content:space-between;color:#e9edef;
background:radial-gradient(80% 60% at 85% 0%,#25d36638,transparent 70%),radial-gradient(70% 60% at 0% 100%,#25d36622,transparent 70%),#07130c}
.art::after{content:"";position:absolute;inset:0;background-image:radial-gradient(#ffffff10 1px,transparent 1px);background-size:22px 22px;mask-image:linear-gradient(180deg,#000,transparent 85%);pointer-events:none}
.art>*{position:relative;z-index:1}
.art .kicker{display:inline-flex;align-items:center;gap:8px;font-size:12.5px;color:#9fe8bb;border:1px solid #25d36640;background:#25d3660f;border-radius:999px;padding:5px 12px;width:max-content}
.art .kicker i{width:6px;height:6px;border-radius:50%;background:#25d366;box-shadow:0 0 0 4px #25d36626}
.art h2{font:400 clamp(28px,2.8vw,40px)/1.12 Newsreader,Georgia,serif;letter-spacing:-.02em;margin:20px 0 0;max-width:15ch;color:#fff}
.chat{display:grid;gap:10px;max-width:420px;margin:40px 0;font-size:14px;line-height:1.45}
.msg{padding:9px 12px 7px;border-radius:12px;max-width:85%;box-shadow:0 1px 1px #0000004d;opacity:0;animation:pop .5s cubic-bezier(.2,.8,.2,1) forwards}
.msg small{display:block;text-align:right;font-size:11px;color:#ffffff80;margin-top:2px}
.msg.me{justify-self:end;background:#005c4b;border-top-right-radius:4px}
.msg.ai{background:#1f2c34;border-top-left-radius:4px}
.msg.ai b{color:#25d366;font-weight:600;display:block;font-size:12.5px;margin-bottom:2px}
.msg:nth-child(2){animation-delay:.5s}.msg:nth-child(3){animation-delay:1.1s}.msg:nth-child(4){animation-delay:1.7s}
@keyframes pop{from{opacity:0;transform:translateY(8px) scale(.98)}to{opacity:1;transform:none}}
.art .apps{display:flex;align-items:center;gap:12px;font-size:13px;color:#ffffffa6}
.art .apps span{color:#fff;display:inline-grid;place-items:center;width:30px;height:30px;border-radius:50%;background:#ffffff14;border:1px solid #ffffff1f}
.art .apps span svg{width:15px;height:15px}
@media (prefers-reduced-motion:reduce){.msg{animation:none;opacity:1}}
@media (max-width:900px){.auth{grid-template-columns:1fr}.art{display:none}}
`;

/** Google's four-colour "G", as their sign-in branding asks. */
const GOOGLE = `<svg viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>`;

const SERIF = `<link href="https://fonts.googleapis.com/css2?family=Newsreader:opsz,wght@6..72,400&display=swap" rel="stylesheet">`;

/** The right half: what waba.cloud is, shown as a WhatsApp chat with the assistant. Hidden on phones. */
const ART = `<aside class="art" aria-hidden="true">
<div><span class="kicker"><i></i>WhatsApp Business API, run by your AI</span>
<h2>Tell it what to send. It handles the rest.</h2></div>
<div class="chat">
<div class="msg me">Send the order update to everyone who bought yesterday<small>10:42</small></div>
<div class="msg ai"><b>waba.cloud</b>214 people, using the approved “order_update” template. Test batch of 20 first, then the rest.<small>10:42</small></div>
<div class="msg me">Go<small>10:43</small></div>
<div class="msg ai"><b>waba.cloud</b>Done: 209 delivered, 141 read so far. 2 opted out and won't get marketing again.<small>10:51</small></div>
</div>
<div class="apps">${(["claude", "openai", "codex"] as const).map((k) => `<span>${LOGOS[k]}</span>`).join("")}Works in the console, or from Claude, ChatGPT and Codex</div>
</aside>`;

function authLayout(title: string, inner: string) {
  return `<!doctype html><html lang="en"><head>${headCommon(`${title} · waba.cloud`)}${SERIF}
<style>${THEME_CSS}${CSS}</style></head><body>
<div class="auth"><div class="side"><div class="top"><a class="brand" href="/">${MARK}waba.cloud</a>${THEME_TOGGLE}</div>
<div class="box">${inner}
<p class="fine">By continuing you agree to the <a href="/terms">Terms</a> and <a href="/privacy">Privacy Policy</a>.</p></div></div>
${ART}</div>
<script>${THEME_JS}</script>
</body></html>`;
}

export function loginPage(o: { next: string; error?: string; google: boolean; inviteOnly: boolean }) {
  return authLayout(
    "Log in",
    `<div id="se"><h1>Welcome to waba.cloud</h1><p class="sub">Log in or create your account. It's the same steps either way.</p>
${o.google ? `<a class="btn google" href="/login/google?next=${encodeURIComponent(o.next)}">${GOOGLE}Continue with Google</a>
<div class="or">or</div>` : ""}
<form id="fe" method="post" novalidate>
<label class="field"><span>Email</span><input name="email" type="email" autocomplete="email" required ${o.google ? "" : "autofocus"} placeholder="you@company.com"></label>
${o.inviteOnly ? `<label class="field"><span>Invite code <small>(new workspaces only)</small></span><input name="invite" autocomplete="off"></label>` : ""}
<button class="btn solid full">Email me a code</button><p class="err" role="alert"${o.error ? "" : " hidden"}>${esc(o.error ?? "")}</p></form></div>
<div id="sc" hidden><h1>Check your email</h1><p class="sub">We sent a 6-digit code to <b id="em"></b>. It expires in 15 minutes.</p>
<form id="fc" method="post" novalidate>
<label class="field"><span>Code</span><input class="otp" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label>
<button class="btn solid full">Continue</button><p class="err" role="alert" hidden></p></form>
<p style="margin:18px 0 0"><a class="back" href="/login" id="back">Use a different email</a></p></div>
<script>(()=>{const NEXT=${JSON.stringify(o.next).replace(/</g, "\\u003c")};const $=id=>document.getElementById(id),fe=$('fe'),fc=$('fc');let ch=null;
const post=async(u,body,f)=>{const err=f.querySelector('.err'),btn=f.querySelector('button');err.hidden=true;btn.disabled=true;try{const r=await fetch(u,{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify(body)});const j=await r.json();if(!r.ok)throw new Error(j.error&&j.error.message||'Something went wrong.');return j}catch(x){err.textContent=x.message;err.hidden=false;return null}finally{btn.disabled=false}};
fe.addEventListener('submit',async e=>{e.preventDefault();const j=await post('/login/email.json',{email:fe.email.value,invite:fe.invite?fe.invite.value:undefined,next:NEXT},fe);if(j){ch=j.challenge;$('em').textContent=j.email;$('se').hidden=true;$('sc').hidden=false;fc.code.value='';fc.code.focus()}});
fc.addEventListener('submit',async e=>{e.preventDefault();const j=await post('/login/code.json',{challenge:ch,code:fc.code.value.trim(),next:NEXT},fc);if(j)location.href=NEXT});
fc.code.addEventListener('input',()=>{if(/^\\d{6}$/.test(fc.code.value.trim()))fc.requestSubmit()});
$('back').addEventListener('click',e=>{e.preventDefault();$('sc').hidden=true;$('se').hidden=false;fe.email.focus()});})();</script>`,
  );
}

/** A sign-in link from an agent: a page that signs in with a POST, so link scanners can't use the link up. */
export function loginLinkPage(token: string) {
  return authLayout(
    "Signing you in",
    `<h1>Signing you in…</h1><p class="sub">Your AI agent sent you a link to the waba.cloud console.</p>
<form id="lf" method="post" action="/login/link"><input type="hidden" name="token" value="${esc(token)}"><button class="btn solid full">Continue to the console</button></form>
<script>document.getElementById('lf').submit()</script>`,
  );
}
