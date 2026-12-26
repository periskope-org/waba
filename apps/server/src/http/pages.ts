import { esc, MARK, headCommon, THEME_CSS, THEME_TOGGLE, THEME_JS } from "./theme.js";

function layout(title: string, service: string, body: string, extraHead = "") {
  return `<!doctype html><html lang="en"><head>${headCommon(`${title} · ${service}`)}
<style>${THEME_CSS}
body{display:grid;place-items:center;min-height:100vh;padding:16px;background:radial-gradient(60% 40% at 50% 0%,var(--green-bg),transparent 70%),var(--bg)}
main{background:var(--card);border:1px solid var(--line2);border-radius:18px;box-shadow:var(--shadow);max-width:440px;width:100%;padding:28px}
.top{display:flex;align-items:center;justify-content:space-between;margin:0 0 22px}.top .brand .mark{width:30px;height:30px}.top .tt{margin-right:-8px}
h1{font-size:22px;font-weight:600;letter-spacing:-.02em;line-height:1.25;margin:0 0 8px}p{color:var(--ink2);margin:0 0 18px}strong{color:var(--ink);font-weight:500}
label{display:block;font-weight:500;font-size:14px;margin:16px 0 6px}
input{width:100%;height:44px;padding:0 12px;border:1px solid var(--line2);border-radius:10px;background:var(--bg1);color:var(--ink);font-size:16px;transition:border-color .15s}
input:hover{border-color:var(--line3)}input:focus{outline:none;border-color:var(--green);box-shadow:0 0 0 3px var(--green-bg)}
main button:not(.tt){width:100%;height:44px;margin-top:20px;padding:0 16px;border:1px solid var(--solid);border-radius:10px;background:var(--solid);color:var(--solid-ink);font-weight:500;font-size:15px;transition:background .15s,border-color .15s}
main button:not(.tt):hover{background:var(--solid-hover)}main button:not(.tt)[disabled]{opacity:.5;cursor:default}
main button.secondary{background:var(--btn-bg);color:var(--ink);border-color:var(--line2);margin-top:10px}main button.secondary:hover{background:var(--btn-hover);border-color:var(--line3)}
.err{color:var(--bad);font-size:14px;margin-top:10px}.scopes{margin:12px 0 18px;padding-left:18px;color:var(--ink)}.scopes li{margin:0 0 6px}.scopes li::marker{color:var(--green)}
.small{font-size:13px;color:var(--muted)}label .small{font-weight:400}
code{font-size:.9em;background:var(--bg2);border:1px solid var(--line2);padding:1px 6px;border-radius:6px}ol{padding-left:18px;color:var(--ink2)}ol li{margin:0 0 6px}ol li::marker{color:var(--green)}.ok{color:var(--green-ink);font-weight:600}
</style>${extraHead}</head><body><main><div class="top"><span class="brand">${MARK}${esc(service)}</span>${THEME_TOGGLE}</div>${body}</main><script>${THEME_JS}</script></body></html>`;
}

const SCOPE_TEXT: Record<string, string> = {
  "whatsapp.read": "See your WhatsApp workspaces, numbers, templates, messages and events",
  "whatsapp.manage": "Connect numbers and manage their settings",
  "messages.send": "Send WhatsApp messages on your behalf",
  "templates.manage": "Create, edit and delete message templates",
  "webhooks.manage": "Manage webhook endpoints",
};

export const loginPage = (service: string, req: string, clientName: string, error?: string, inviteOnly = false) =>
  layout(
    "Sign in",
    service,
    `<h1>Sign in to ${esc(service)}</h1><p><strong>${esc(clientName)}</strong> wants to manage WhatsApp Business for you. Enter your email; new emails get a new account.</p>
<form method="post" action="/oauth/login"><input type="hidden" name="req" value="${esc(req)}">
<label for="email">Work email</label><input id="email" name="email" type="email" autocomplete="email" required autofocus>
<label for="name">Company name <span class="small">(new workspaces only)</span></label><input id="name" name="name" autocomplete="organization">${
      inviteOnly ? `<label for="invite">Invite code <span class="small">(new workspaces only)</span></label><input id="invite" name="invite" autocomplete="off">` : ""
    }
<button>Email me a code</button>${error ? `<div class="err">${esc(error)}</div>` : ""}</form>`,
  );

export const codePage = (service: string, req: string, challengeId: string, email: string, error?: string) =>
  layout(
    "Enter code",
    service,
    `<h1>Check your email</h1><p>We sent a 6-digit code to <strong>${esc(email)}</strong>.</p>
<form method="post" action="/oauth/verify"><input type="hidden" name="req" value="${esc(req)}"><input type="hidden" name="challenge" value="${esc(challengeId)}">
<label for="code">Code</label><input id="code" name="code" inputmode="numeric" autocomplete="one-time-code" pattern="[0-9]{6}" required autofocus>
<button>Continue</button>${error ? `<div class="err">${esc(error)}</div>` : ""}</form>`,
  );

export const consentPage = (service: string, req: string, clientName: string, redirectHost: string, email: string, scopes: string[]) =>
  layout(
    "Allow access",
    service,
    `<h1>Allow ${esc(clientName)}?</h1><p>Signed in as <strong>${esc(email)}</strong>. ${esc(clientName)} will be able to:</p>
<ul class="scopes">${scopes.map((s) => `<li>${esc(SCOPE_TEXT[s] ?? s)}</li>`).join("")}</ul>
<p class="small">You'll return to <code>${esc(redirectHost)}</code>. You can revoke access at any time.</p>
<form method="post" action="/oauth/consent"><input type="hidden" name="req" value="${esc(req)}">
<button name="decision" value="approve">Allow</button><button class="secondary" name="decision" value="deny">Cancel</button></form>`,
  );

export const errorPage = (service: string, title: string, message: string) => layout(title, service, `<h1>${esc(title)}</h1><p>${esc(message)}</p>`);

/** Hosted Embedded Signup. The FB JS SDK handles the Meta side; we post the result to our server. */
export function onboardPage(o: {
  service: string;
  token: string;
  mode: "cloud_api" | "coexistence";
  appId: string;
  configId: string;
  graphVersion: string;
  accountName: string;
}) {
  const extras = o.mode === "coexistence" ? { setup: {}, featureType: "whatsapp_business_app_onboarding" } : { setup: {} };
  const steps =
    o.mode === "coexistence"
      ? `<ol><li>Log in with the Facebook account that manages your business.</li><li>Choose <em>Connect your existing WhatsApp Business app</em> and enter your number. Facebook shows a code.</li><li>On your phone, open the message from Facebook Business in the WhatsApp Business app. Tap <em>Connect</em>, then <em>Connect to the Business Platform</em>, then <em>Confirm</em>.</li><li>Go back to Facebook’s window, enter the code if it asks, and finish there.</li></ol>`
      : `<ol><li>Log in with the Facebook account that manages your business.</li><li>Pick or create your business and WhatsApp account.</li><li>Add your number and enter the code you receive.</li></ol>`;
  const script = `
window.fbAsyncInit=function(){FB.init({appId:${JSON.stringify(o.appId)},autoLogAppEvents:true,xfbml:false,version:${JSON.stringify(o.graphVersion)}});document.getElementById('go').disabled=false;};
let session=null,code=null,done=false,ended=false,openedAt=0;const st=document.getElementById('status');
function show(t,cls){st.textContent=t;st.className=cls||'small';}
window.addEventListener('message',(e)=>{if(!/(^|\\.)facebook\\.com$/.test(new URL(e.origin).hostname))return;let d;try{d=typeof e.data==='string'?JSON.parse(e.data):e.data}catch{return}
 if(!d||d.type!=='WA_EMBEDDED_SIGNUP')return;
 if(d.event==='CANCEL'||d.event==='ERROR'){const x=d.data||{};const err=x.error_message||(d.event==='ERROR'?'Meta reported an error':undefined);ended=true;post('cancel',{current_step:x.current_step,error:err,error_code:x.error_id?String(x.error_id):undefined});show(err?'Meta stopped the signup: '+err:'Signup was closed before finishing. You can try again.','err');return;}
 session={event:d.event,...d.data};maybeComplete();});
function post(path,body){return fetch(location.pathname+'/'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)})}
async function maybeComplete(){if(done||!session||!code)return;done=true;show('Connecting your number… this takes a few seconds.');
 const r=await post('complete',{code,event:session.event,waba_id:session.waba_id,phone_number_id:session.phone_number_id,business_id:session.business_id});
 const j=await r.json().catch(()=>({}));if(r.ok){show('Connected! You can close this tab and return to your AI assistant.','ok');document.getElementById('go').style.display='none';}
 else{done=false;show((j.error&&j.error.message)||'Something went wrong. Please try again.','err');}}
document.getElementById('go').onclick=()=>{openedAt=Date.now();ended=false;show('Complete the steps in the Facebook window…');
 FB.login((resp)=>{if(resp.authResponse&&resp.authResponse.code){code=resp.authResponse.code;setTimeout(()=>{if(!session)show('Waiting for Meta to finish…')},3000);maybeComplete();}else if(!session){if(!ended){ended=true;post('cancel',{current_step:'window_closed after '+Math.round((Date.now()-openedAt)/1000)+'s'});show('Facebook’s window closed before signup finished. If you didn’t close it, allow pop-ups for this page and try again. If it happens again, or Facebook showed an error, email support@waba.cloud.','err');}}},
 {config_id:${JSON.stringify(o.configId)},response_type:'code',override_default_response_type:true,extras:${JSON.stringify(extras)}});};`;
  return layout(
    "Connect WhatsApp",
    o.service,
    `<h1>Connect WhatsApp</h1><p>For <strong>${esc(o.accountName)}</strong> · ${o.mode === "coexistence" ? "keep using the WhatsApp Business app" : "WhatsApp Cloud API"}</p>${steps}
<button id="go" disabled>Continue with Facebook</button><div id="status" class="small" style="margin-top:12px" role="status" aria-live="polite"></div>
<script async defer crossorigin="anonymous" src="https://connect.facebook.net/en_US/sdk.js"></script><script>${script}</script>`,
  );
}
