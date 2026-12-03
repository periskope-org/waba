import type { Metadata } from "next";
import { AutoSubmit } from "./auto-submit";

export const metadata: Metadata = { title: "Signing you in", referrer: "no-referrer", robots: { index: false } };

/** Sign-in links from an agent (console_login_link). Signing in takes a POST, so link scanners can't use the link up. */
export default async function LinkPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-xl font-semibold tracking-tight">Signing you in…</h1>
        <p className="text-sm text-muted-foreground">Your AI agent sent you a link to the waba.cloud console.</p>
      </div>
      <AutoSubmit token={token.slice(0, 200)} />
    </div>
  );
}
