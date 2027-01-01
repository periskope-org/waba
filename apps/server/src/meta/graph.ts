import { AppError } from "../lib/errors.js";
import { createHmac } from "node:crypto";

export type FetchLike = typeof fetch;

export interface MetaErrorBody {
  message?: string;
  type?: string;
  code?: number;
  error_subcode?: number;
  error_user_title?: string;
  error_user_msg?: string;
  error_data?: { details?: string };
  fbtrace_id?: string;
}

/** Translate well-known Meta error codes into actionable hints for an agent. */
const HINTS: Record<number, string> = {
  190: "The business token is invalid or was revoked. The customer must reconnect: call onboarding_start again.",
  10: "Our app lacks permission for this asset. The customer must reconnect and grant access to this WABA.",
  200: "Permission error. The customer must reconnect and grant access to this WABA.",
  4: "App-level rate limit hit. Wait and retry later.",
  80007: "WABA rate limit hit. Back off and retry later.",
  130429: "Throughput limit reached for this number. Retry with backoff.",
  131026: "Message undeliverable: the recipient may not be on WhatsApp or on an old app version.",
  131047: "More than 24 hours since the customer last messaged. Send an approved template instead.",
  131048: "Spam rate limit hit; the number's quality is suffering. Slow down and review content.",
  131049: "Meta chose not to deliver this marketing message to protect ecosystem health. Try later or another template.",
  131066: "Meta didn't deliver this marketing message because of the template's quality or, for a max price template, its price. Improve the template (see quality_score in template_list) or use another one.",
  131050: "The user has stopped marketing messages from this business. Do not retry marketing to them.",
  131056: "Too many messages to the same user in a short time. Wait before retrying.",
  132000: "Template parameter count mismatch. Check the template's variables with template_get.",
  132001: "Template does not exist in that language or is not approved. Check template_list.",
  132015: "Template is paused for low quality. Edit it or use another template.",
  133005: "This number already has a two-step verification PIN (set in WhatsApp Manager or by another app). Ask the human for it and call phone_register with pin.",
  133010: "Meta has this number as not registered. For a cloud_api number, call phone_register. A coexistence number must not be registered: check meta_status with phone_get, and connect it again with onboarding_start if it isn't CONNECTED.",
  136024: "Number already verified; skip verification and call phone_register.",
  2593109: "The business declined to share chat history during coexistence onboarding.",
};

/** What to do about a Meta error code, when we know. */
export const metaHint = (code: number | undefined) => (code === undefined ? undefined : HINTS[code]);

/** Hints that depend on the message, for codes Meta reuses for different problems. */
const MESSAGE_HINTS: [RegExp, string][] = [
  [
    /Paid Message Account/i,
    "This number belongs to more than one WhatsApp Business Account, and Meta tried to bill one our app can't access. Sends name the connected account (messaging_account_id), so retrying should work; if it keeps failing, the other account is still claiming the number. Reconnecting won't fix it.",
  ],
];

export class MetaApiError extends AppError {
  constructor(public httpStatus: number, public meta: MetaErrorBody) {
    const code = meta.code ?? 0;
    const msg = meta.error_user_msg || meta.error_data?.details || meta.message || `Meta API error ${httpStatus}`;
    const hint = MESSAGE_HINTS.find(([re]) => re.test(meta.message ?? "") || re.test(msg))?.[1] ?? HINTS[code] ?? HINTS[meta.error_subcode ?? -1];
    super(`meta_${code}${meta.error_subcode ? `_${meta.error_subcode}` : ""}`, msg, hint, 502, {
      meta_code: code,
      meta_subcode: meta.error_subcode,
      fbtrace_id: meta.fbtrace_id,
    });
  }
}

export interface GraphOptions {
  appId: string;
  appSecret: string;
  version: string;
  fetch?: FetchLike;
  baseUrl?: string;
  /** Retries for 5xx / transient errors. */
  retries?: number;
}

/**
 * Thin, typed Graph API client. Every call takes the customer's business token explicitly —
 * we never call Meta on a customer's behalf with our own system token.
 */
export class Graph {
  private f: FetchLike;
  private base: string;
  constructor(private o: GraphOptions) {
    this.f = o.fetch ?? fetch;
    this.base = (o.baseUrl ?? "https://graph.facebook.com") + "/" + o.version;
  }

  private proof(token: string) {
    return createHmac("sha256", this.o.appSecret).update(token).digest("hex");
  }

  async call<T = any>(
    method: "GET" | "POST" | "DELETE",
    path: string,
    token: string | null,
    opts: { query?: Record<string, string | number | undefined>; body?: unknown; form?: FormData } = {},
  ): Promise<T> {
    const url = new URL(this.base + path);
    for (const [k, v] of Object.entries(opts.query ?? {})) if (v !== undefined) url.searchParams.set(k, String(v));
    if (token && this.o.appSecret) url.searchParams.set("appsecret_proof", this.proof(token));
    const headers: Record<string, string> = {};
    if (token) headers.authorization = `Bearer ${token}`;
    let body: BodyInit | undefined;
    if (opts.form) body = opts.form;
    else if (opts.body !== undefined) {
      headers["content-type"] = "application/json";
      body = JSON.stringify(opts.body);
    }
    const retries = this.o.retries ?? 2;
    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await this.f(url, { method, headers, body, signal: AbortSignal.timeout(20_000) });
      } catch (e) {
        if (attempt < retries) {
          await sleep(250 * 2 ** attempt);
          continue;
        }
        throw new AppError("meta_unreachable", `Could not reach Meta Graph API: ${(e as Error).message}`, "Retry shortly.", 503);
      }
      const text = await res.text();
      const json = text ? safeJson(text) : {};
      if (res.ok) return json as T;
      const err = (json as { error?: MetaErrorBody }).error ?? { message: text.slice(0, 300) };
      const transient = res.status >= 500 || err.code === 1 || err.code === 2;
      if (transient && attempt < retries) {
        await sleep(250 * 2 ** attempt);
        continue;
      }
      throw new MetaApiError(res.status, err);
    }
  }

  // ── Onboarding ──
  exchangeCode(code: string) {
    return this.call<{ access_token: string; token_type?: string }>("GET", "/oauth/access_token", null, {
      query: { client_id: this.o.appId, client_secret: this.o.appSecret, code },
    });
  }
  subscribeApp(wabaId: string, token: string) {
    return this.call<{ success: boolean }>("POST", `/${wabaId}/subscribed_apps`, token);
  }
  unsubscribeApp(wabaId: string, token: string) {
    return this.call<{ success: boolean }>("DELETE", `/${wabaId}/subscribed_apps`, token);
  }
  getWaba(wabaId: string, token: string) {
    return this.call<Record<string, any>>("GET", `/${wabaId}`, token, {
      query: { fields: "id,name,account_review_status,business_verification_status,currency,timezone_id,message_template_namespace" },
    });
  }

  // ── Phone numbers ──
  static PHONE_FIELDS =
    "id,display_phone_number,verified_name,quality_rating,code_verification_status,status,name_status,throughput,platform_type,is_on_biz_app,whatsapp_business_manager_messaging_limit,last_onboarded_time";
  listPhoneNumbers(wabaId: string, token: string) {
    return this.call<{ data: Record<string, any>[] }>("GET", `/${wabaId}/phone_numbers`, token, { query: { fields: Graph.PHONE_FIELDS } });
  }
  getPhoneNumber(pnId: string, token: string) {
    return this.call<Record<string, any>>("GET", `/${pnId}`, token, { query: { fields: Graph.PHONE_FIELDS } });
  }
  register(pnId: string, token: string, pin: string) {
    return this.call<{ success: boolean }>("POST", `/${pnId}/register`, token, { body: { messaging_product: "whatsapp", pin } });
  }
  deregister(pnId: string, token: string) {
    return this.call<{ success: boolean }>("POST", `/${pnId}/deregister`, token);
  }
  requestCode(pnId: string, token: string, codeMethod: "SMS" | "VOICE", language: string) {
    return this.call<{ success: boolean }>("POST", `/${pnId}/request_code`, token, { body: { code_method: codeMethod, language } });
  }
  verifyCode(pnId: string, token: string, code: string) {
    return this.call<{ success: boolean }>("POST", `/${pnId}/verify_code`, token, { body: { code } });
  }
  setPin(pnId: string, token: string, pin: string) {
    return this.call<{ success: boolean }>("POST", `/${pnId}`, token, { body: { pin } });
  }
  getProfile(pnId: string, token: string) {
    return this.call<{ data: Record<string, any>[] }>("GET", `/${pnId}/whatsapp_business_profile`, token, {
      query: { fields: "about,address,description,email,profile_picture_url,websites,vertical" },
    });
  }
  updateProfile(pnId: string, token: string, profile: Record<string, unknown>) {
    return this.call<{ success: boolean }>("POST", `/${pnId}/whatsapp_business_profile`, token, {
      body: { messaging_product: "whatsapp", ...profile },
    });
  }
  smbAppData(pnId: string, token: string, syncType: "smb_app_state_sync" | "history") {
    return this.call<{ request_id?: string; success?: boolean }>("POST", `/${pnId}/smb_app_data`, token, {
      body: { messaging_product: "whatsapp", sync_type: syncType },
    });
  }

  // ── Templates ──
  listTemplates(wabaId: string, token: string, q: { status?: string; name?: string; limit?: number; after?: string }) {
    return this.call<{ data: Record<string, any>[]; paging?: { cursors?: { after?: string }; next?: string } }>(
      "GET",
      `/${wabaId}/message_templates`,
      token,
      { query: { fields: "id,name,status,category,language,components,parameter_format,quality_score,rejected_reason", ...q } },
    );
  }
  getTemplate(templateId: string, token: string) {
    return this.call<Record<string, any>>("GET", `/${templateId}`, token, {
      query: { fields: "id,name,status,category,language,components,parameter_format,quality_score,rejected_reason" },
    });
  }
  createTemplate(wabaId: string, token: string, body: Record<string, unknown>) {
    return this.call<{ id: string; status: string; category: string }>("POST", `/${wabaId}/message_templates`, token, { body });
  }
  editTemplate(templateId: string, token: string, body: Record<string, unknown>) {
    return this.call<{ success: boolean }>("POST", `/${templateId}`, token, { body });
  }
  deleteTemplate(wabaId: string, token: string, name: string, hsmId?: string) {
    return this.call<{ success: boolean }>("DELETE", `/${wabaId}/message_templates`, token, { query: { name, hsm_id: hsmId } });
  }

  // ── Marketing Messages API ──
  getMarketingMessagesStatus(wabaId: string, token: string) {
    return this.call<{ marketing_messages_onboarding_status?: string; disable_marketing_messages_on_cloud_api?: boolean }>("GET", `/${wabaId}`, token, {
      query: { fields: "marketing_messages_onboarding_status,disable_marketing_messages_on_cloud_api" },
    });
  }
  /** Asks the business's admins (by email) to accept the Marketing Messages API terms. */
  requestMarketingMessagesOnboarding(businessId: string, token: string) {
    return this.call<{ request_id?: string }>("POST", `/${businessId}/onboard_partners_to_mm_lite`, token, { body: {} });
  }
  sendMarketingMessage(pnId: string, token: string, body: Record<string, unknown>) {
    return this.call<{ messages: { id: string; message_status?: string }[]; contacts?: { input: string; wa_id?: string; user_id?: string }[] }>(
      "POST",
      `/${pnId}/marketing_messages`,
      token,
      { body: { messaging_product: "whatsapp", ...body } },
    );
  }

  // ── Messaging ──
  sendMessage(pnId: string, token: string, body: Record<string, unknown>) {
    return this.call<{ messages: { id: string; message_status?: string }[]; contacts?: { input: string; wa_id?: string; user_id?: string }[] }>(
      "POST",
      `/${pnId}/messages`,
      token,
      { body: { messaging_product: "whatsapp", ...body } },
    );
  }
  markRead(pnId: string, token: string, wamid: string, typing = false, messagingAccountId?: string) {
    return this.call<{ success: boolean }>("POST", `/${pnId}/messages`, token, {
      body: {
        messaging_product: "whatsapp",
        ...(messagingAccountId ? { messaging_account_id: messagingAccountId } : {}),
        status: "read",
        message_id: wamid,
        ...(typing ? { typing_indicator: { type: "text" } } : {}),
      },
    });
  }
  uploadMedia(pnId: string, token: string, file: Blob, filename: string, mimeType: string) {
    const form = new FormData();
    form.set("messaging_product", "whatsapp");
    form.set("type", mimeType);
    form.set("file", file, filename);
    return this.call<{ id: string }>("POST", `/${pnId}/media`, token, { form });
  }
  getMedia(mediaId: string, token: string) {
    return this.call<{ url: string; mime_type: string; sha256: string; file_size: number; id: string }>("GET", `/${mediaId}`, token);
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
function safeJson(t: string): unknown {
  try {
    return JSON.parse(t);
  } catch {
    return { error: { message: t.slice(0, 300) } };
  }
}
