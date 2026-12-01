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
