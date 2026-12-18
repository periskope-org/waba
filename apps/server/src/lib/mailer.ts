/** The provider refused the recipient's address as invalid. */
export class InvalidRecipientError extends Error {}

export interface Mailer {
  send(to: string, subject: string, text: string): Promise<void>;
}

export class LogMailer implements Mailer {
  public sent: { to: string; subject: string; text: string }[] = [];
  constructor(private log: (msg: string) => void = console.log) {}
  async send(to: string, subject: string, text: string) {
    this.sent.push({ to, subject, text });
    this.log(`[mail] to=${to} subject=${JSON.stringify(subject)}\n${text}`);
  }
}

export class ResendMailer implements Mailer {
  constructor(private apiKey: string, private from: string) {}
  async send(to: string, subject: string, text: string) {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { authorization: `Bearer ${this.apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({ from: this.from, to, subject, text }),
    });
    if (!res.ok) throw new Error(`Email send failed: ${res.status} ${await res.text()}`);
  }
}

/** AutoSend (https://docs.autosend.com/api-reference/mails/send). `from` must be on a domain verified in AutoSend. */
export class AutoSendMailer implements Mailer {
  constructor(private o: { apiKey: string; from: string; replyTo?: string; fetch?: typeof fetch }) {}
  async send(to: string, subject: string, text: string) {
    const addr = (s: string) => {
      const m = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(s);
      return m ? { email: m[2]!.trim(), ...(m[1] ? { name: m[1].replace(/^"|"$/g, "") } : {}) } : { email: s.trim() };
    };
    const clean = (s: string) => s.replace(/[\r\n]+/g, " ").trim();
    const res = await (this.o.fetch ?? fetch)("https://api.autosend.com/v1/mails/send", {
      method: "POST",
      headers: { authorization: `Bearer ${this.o.apiKey}`, "content-type": "application/json" },
      body: JSON.stringify({
        from: addr(clean(this.o.from)),
        to: { email: clean(to) },
        ...(this.o.replyTo ? { replyTo: addr(clean(this.o.replyTo)) } : {}),
        subject: clean(subject),
        text,
      }),
    });
    const body = (await res.json().catch(() => ({}))) as { success?: boolean };
    const detail = `AutoSend send failed: ${res.status} ${JSON.stringify(body).slice(0, 300)}`;
    if (res.status === 400 && /to\.email/i.test(JSON.stringify(body))) throw new InvalidRecipientError(detail);
    if (!res.ok || body.success === false) throw new Error(detail);
  }
}

/**
 * Sends through Gmail as a Google Workspace user, using domain-wide delegation. On Cloud Run there
 * is no key file: the runtime service account signs the delegation JWT with the IAM Credentials API
 * (it needs roles/iam.serviceAccountTokenCreator on itself), and a Workspace admin authorizes its
 * client ID for https://www.googleapis.com/auth/gmail.send.
 */
export class GmailMailer implements Mailer {
  private token?: { value: string; exp: number };
  constructor(
    private o: {
      sender: string;
      from: string;
      replyTo?: string;
      serviceAccount?: string;
      /** OAuth refresh token for the sender's own mailbox. When set, used instead of domain-wide delegation. */
      oauth?: { clientId: string; clientSecret: string; refreshToken: string };
      fetch?: typeof fetch;
    },
  ) {}

  private get f() {
    return this.o.fetch ?? fetch;
  }

  private async metadata(path: string) {
    const r = await this.f(`http://metadata.google.internal/computeMetadata/v1/${path}`, { headers: { "Metadata-Flavor": "Google" } });
    if (!r.ok) throw new Error(`metadata ${path}: ${r.status}`);
    return r;
  }

  private async accessToken(): Promise<string> {
    if (this.token && this.token.exp > Date.now() + 60_000) return this.token.value;
    if (this.o.oauth) {
      const { clientId, clientSecret, refreshToken } = this.o.oauth;
      const r = await this.f("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ grant_type: "refresh_token", client_id: clientId, client_secret: clientSecret, refresh_token: refreshToken }),
      });
      if (!r.ok) throw new Error(`Gmail OAuth refresh failed: ${r.status} ${await r.text()}`);
      const t = (await r.json()) as { access_token: string; expires_in: number };
      this.token = { value: t.access_token, exp: Date.now() + t.expires_in * 1000 };
      return t.access_token;
    }
    const sa = this.o.serviceAccount || (await (await this.metadata("instance/service-accounts/default/email")).text());
    const own = (await (await this.metadata("instance/service-accounts/default/token")).json()) as { access_token: string };
    const now = Math.floor(Date.now() / 1000);
    const claims = { iss: sa, sub: this.o.sender, scope: "https://www.googleapis.com/auth/gmail.send", aud: "https://oauth2.googleapis.com/token", iat: now, exp: now + 3600 };
    const signed = await this.f(`https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${encodeURIComponent(sa)}:signJwt`, {
      method: "POST",
      headers: { authorization: `Bearer ${own.access_token}`, "content-type": "application/json" },
      body: JSON.stringify({ payload: JSON.stringify(claims) }),
    });
    if (!signed.ok) throw new Error(`signJwt failed: ${signed.status} ${await signed.text()}`);
    const { signedJwt } = (await signed.json()) as { signedJwt: string };
    const tr = await this.f("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer", assertion: signedJwt }),
    });
    if (!tr.ok) throw new Error(`delegated token failed (is domain-wide delegation set up?): ${tr.status} ${await tr.text()}`);
    const t = (await tr.json()) as { access_token: string; expires_in: number };
    this.token = { value: t.access_token, exp: Date.now() + t.expires_in * 1000 };
    return t.access_token;
  }

  async send(to: string, subject: string, text: string) {
    const clean = (s: string) => s.replace(/[\r\n]+/g, " ").trim();
    const b64 = (s: string) => Buffer.from(s, "utf8").toString("base64");
    const mime = [
      `From: ${clean(this.o.from)}`,
      `To: ${clean(to)}`,
      ...(this.o.replyTo ? [`Reply-To: ${clean(this.o.replyTo)}`] : []),
      `Subject: =?UTF-8?B?${b64(clean(subject))}?=`,
      "MIME-Version: 1.0",
      "Content-Type: text/plain; charset=UTF-8",
      "Content-Transfer-Encoding: base64",
      "",
      b64(text).replace(/.{76}/g, "$&\r\n"),
    ].join("\r\n");
    const res = await this.f("https://gmail.googleapis.com/gmail/v1/users/me/messages/send", {
      method: "POST",
      headers: { authorization: `Bearer ${await this.accessToken()}`, "content-type": "application/json" },
      body: JSON.stringify({ raw: Buffer.from(mime, "utf8").toString("base64url") }),
    });
    if (!res.ok) throw new Error(`Gmail send failed: ${res.status} ${await res.text()}`);
  }
}
