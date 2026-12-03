/**
 * Sign-in pages (/login, /login/link/<token>), ported from the server-rendered site (site-v2): same look.
 * The forms now sign in through the JSON endpoints (/login/email.json, /login/code.json) instead of
 * posting form pages.
 */
import { esc, headCommon, MARK, THEME_CSS, THEME_JS, THEME_TOGGLE } from "./theme";

const CSS = `
.card{background:var(--card);border:1px solid var(--line2);border-radius:14px}
.field{display:grid;gap:6px;margin:0 0 14px}.field>span{font-size:13px;font-weight:500}.field small{color:var(--muted);font-size:12.5px}
.input,.field input:not([type=checkbox]),.field select,.field textarea{width:100%;height:38px;border:1px solid var(--line2);border-radius:10px;background:var(--card);padding:0 12px;font-size:14px}
.field textarea{height:auto;padding:10px 12px;resize:vertical}
.input:focus,.field input:focus,.field select:focus,textarea:focus{outline:none;border-color:var(--green);box-shadow:0 0 0 3px var(--green-bg)}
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
.auth [hidden]{display:none!important}
`;

const GOOGLE = `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="#EA4335" d="M12 10.2v3.9h5.4c-.2 1.3-1.6 3.8-5.4 3.8-3.2 0-5.9-2.7-5.9-6s2.7-6 5.9-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.3 14.6 2.3 12 2.3 6.6 2.3 2.3 6.6 2.3 12s4.3 9.7 9.7 9.7c5.6 0 9.3-3.9 9.3-9.5 0-.6-.1-1.1-.2-1.6z"/><path fill="#34A853" d="M3.5 7.4 6.7 9.8C7.6 7.6 9.6 6 12 6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.3 14.6 2.3 12 2.3 8.3 2.3 5.1 4.4 3.5 7.4z" opacity=".001"/></svg>`;

function authLayout(title: string, inner: string) {
  return `<!doctype html><html lang="en"><head>${headCommon(`${title} · waba.cloud`)}
<style>${THEME_CSS}${CSS}</style></head><body>
<div class="auth">${THEME_TOGGLE}<div class="box"><div class="card">
<a class="brand" href="/">${MARK}waba.cloud</a>
${inner}
</div><p class="fine">By continuing you agree to the <a href="/terms">Terms</a> and <a href="/privacy">Privacy Policy</a>.</p></div></div>
<script>${THEME_JS}</script>
</body></html>`;
}

export function loginPage(o: { next: string; error?: string; google: boolean; inviteOnly: boolean }) {
  return authLayout(
    "Log in",
    `<div id="se"><h1>Log in to waba.cloud</h1><p class="sub">New here? The same steps create your account.</p>
${o.google ? `<a class="btn full" href="/login/google?next=${encodeURIComponent(o.next)}">${GOOGLE}Continue with Google</a>
<div class="or">or</div>` : ""}
<form id="fe" method="post" novalidate>
<label class="field"><span>Email</span><input name="email" type="email" autocomplete="email" required ${o.google ? "" : "autofocus"} placeholder="you@company.com"></label>
${o.inviteOnly ? `<label class="field"><span>Invite code <small>(new workspaces only)</small></span><input name="invite" autocomplete="off"></label>` : ""}
<button class="btn solid full">Email me a code</button><p class="err" role="alert"${o.error ? "" : " hidden"}>${esc(o.error ?? "")}</p></form></div>
<div id="sc" hidden><h1>Check your email</h1><p class="sub">We sent a 6-digit code to <b id="em"></b>. It expires in 15 minutes.</p>
<form id="fc" method="post" novalidate>
<label class="field"><span>Code</span><input class="otp" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" maxlength="6" required></label>
<button class="btn solid full">Continue</button><p class="err" role="alert" hidden></p></form>
<p class="fine" style="margin-top:14px"><a href="/login" id="back">Use a different email</a></p></div>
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
