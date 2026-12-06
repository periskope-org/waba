/**
 * One-line, human descriptions of tool calls for the console assistant: what a read did ("Checked team
 * members") and what a change will do ("Invite jane@acme.com as admin"). Deterministic: from the tool and
 * its input only, never from the model's words, so the approval card says exactly what will run.
 */
import type { ToolDef } from "../mcp/kit.js";

type Input = Record<string, unknown>;
const s = (v: unknown) => (typeof v === "string" ? v : v === undefined || v === null ? "" : JSON.stringify(v));
const q = (v: unknown) => `“${s(v)}”`;
const an = (role: unknown) => (role === "admin" ? "an admin" : role === "member" ? "a member" : s(role));
const count = (v: unknown, noun: string) => {
  const n = Array.isArray(v) ? v.length : 0;
  return `${n} ${noun}${n === 1 ? "" : "s"}`;
};
/** Phone number ids (what tools take) to the number people know, e.g. "+91 98107 08044". */
export type NumberNames = ReadonlyMap<string, string>;
let names: NumberNames = new Map();
/** Non-breaking spaces keep "+91 98107 08044" on one line. */
const num = (v: unknown) => (names.get(s(v)) ?? s(v)).replace(/ /g, "\u00a0");
const onNumber = (i: Input) => (i.phone_number_id ? ` from ${num(i.phone_number_id)}` : "");

function messageKind(m: unknown) {
  const t = (m as { type?: string } | undefined)?.type;
  return t === "template" ? `the ${q((m as { template_name?: string }).template_name)} template` : t ? `${/^[aeiou]/.test(t) ? "an" : "a"} ${t} message` : "a message";
}

/** What a change will do, for the approval card. */
const CHANGE: Record<string, (i: Input) => string> = {
  team_invite: (i) => `Invite ${s(i.email)} as ${s(i.role)}`,
  team_resend_invite: (i) => `Resend the invite to ${s(i.member)}`,
  team_set_role: (i) => `Make ${s(i.member)} ${an(i.role)}`,
  team_remove: (i) => `Remove ${s(i.member)} from the team`,
  workspace_rename: (i) => `Rename the workspace to ${q(i.name)}`,
  console_login_link: (i) => (i.email ? `Email a console sign-in link to ${s(i.email)}` : "Create a console sign-in link"),
  apikey_create: (i) => `Create an API key named ${q(i.name)}`,
  apikey_revoke: (i) => `Revoke API key ${s(i.key_id)}`,
  message_send: (i) => `Send ${messageKind(i.message)} to ${s(i.to)}${onNumber(i)}`,
  message_mark_read: (i) => `Mark message ${s(i.wamid)} as read`,
  template_create: (i) => `Submit template ${q(i.name)} (${s(i.category)}, ${s(i.language)}) to Meta for approval`,
  template_edit: (i) => `Edit template ${s(i.template_id)} and resubmit it to Meta`,
  template_delete: (i) => `Delete template ${q(i.name)}`,
  suppression_add: (i) => `Add ${count(i.wa_ids, "number")} to the do-not-contact list${i.scope === "marketing" ? " (marketing only)" : ""}`,
  suppression_remove: (i) => `Remove ${s(i.wa_id)} from the do-not-contact list`,
  contact_record_opt_in: (i) => `Record marketing consent for ${s(i.wa_id)}`,
  contact_import_opt_ins: (i) => `Import marketing consent for ${count(i.contacts, "contact")}`,
  contact_erase: (i) => `Erase everything stored about ${s(i.wa_id)}`,
  broadcast_create: (i) => `Create broadcast ${q(i.name)} with template ${q(i.template_name)} to ${count(i.recipients, "recipient")}`,
  broadcast_add_recipients: (i) => `Add ${count(i.recipients, "recipient")} to broadcast ${s(i.broadcast_id)}`,
  broadcast_start: (i) => `Start broadcast ${s(i.broadcast_id)}`,
  broadcast_pause: (i) => `Pause broadcast ${s(i.broadcast_id)}`,
  broadcast_resume: (i) => `Resume broadcast ${s(i.broadcast_id)}`,
  broadcast_cancel: (i) => `Cancel broadcast ${s(i.broadcast_id)}`,
  webhook_create: (i) => `Add a webhook sending ${Array.isArray(i.event_types) && i.event_types.length ? (i.event_types as string[]).join(", ") : "all events"} to ${s(i.url)}`,
  webhook_update: (i) => `Update webhook ${s(i.endpoint_id)}`,
  webhook_delete: (i) => `Delete webhook ${s(i.endpoint_id)}`,
  webhook_rotate_secret: (i) => `Rotate the signing secret of webhook ${s(i.endpoint_id)}`,
  webhook_test: (i) => `Send a test event to webhook ${s(i.endpoint_id)}`,
  webhook_replay: (i) => `Replay ${Array.isArray(i.event_ids) ? count(i.event_ids, "event") : "failed events"} to webhook ${s(i.endpoint_id)}`,
  onboarding_start: (i) => `Start connecting a WhatsApp number (${s(i.mode) || "cloud_api"})`,
  whatsapp_account_disconnect: (i) => `Disconnect WhatsApp Business Account ${s(i.waba_id)}`,
  phone_deregister: (i) => `Deregister ${num(i.phone_number_id)}`,
  notice_post: (i) => `Post a notice on Home: ${q(i.title)}`,
  notice_resolve: (i) => `Close notice ${s(i.notice_id)}`,
  profile_update: (i) => `Update the business profile${i.phone_number_id ? ` of ${num(i.phone_number_id)}` : ""}`,
};

/** What a change will do, one line. Tools without a hand-written line show their title and arguments. */
export function changeSummary(name: string, def: ToolDef<any> | undefined, input: Input, numbers: NumberNames = new Map()): string {
  const f = CHANGE[name];
  if (f) {
    names = numbers;
    try {
      return f(input ?? {});
    } finally {
      names = new Map();
    }
  }
  const args = Object.entries(input ?? {})
    .filter(([k, v]) => k !== "confirm" && v !== undefined && typeof v !== "object")
    .slice(0, 3)
    .map(([k, v]) => `${k} ${s(v)}`)
    .join(", ");
  return `${def?.title ?? name}${args ? ` (${args})` : ""}`;
}

const VERB = /^(List|Get|Show|Inspect|Read|Check)\s+/;

/** Activity lines for the changes that run without approval (see DIRECT in agent.ts). */
const DONE: Record<string, string> = {
  setup_profile_set: "Noted your answers",
  setup_step_confirm: "Updated the setup checklist",
  onboarding_start: "Created your WhatsApp signup link",
  notice_resolve: "Closed the notice",
};

/** What a read did, for the muted activity line: "List team members" → "Checked team members". */
export function readLabel(name: string, def: ToolDef<any> | undefined): string {
  if (DONE[name]) return DONE[name];
  const title = def?.title ?? name;
  if (VERB.test(title)) {
    const rest = title.replace(VERB, "");
    return `Checked ${rest.charAt(0).toLowerCase()}${rest.slice(1)}`;
  }
  return title;
}
