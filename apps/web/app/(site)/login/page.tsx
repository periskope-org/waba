import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { LegacyPage } from "@/components/legacy/legacy-page";
import { API_ORIGIN } from "@/lib/config";
import { loginPage } from "@/lib/site/login";

export const dynamic = "force-dynamic";

/** Only same-site console paths. */
const safeNext = (v: unknown) => (typeof v === "string" && /^\/app(\/|$|\?)/.test(v) && !v.startsWith("//") ? v : "/app");

export default async function Login({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = await searchParams;
  const next = safeNext(q.next);
  const jar = await cookies();
  const r = await fetch(`${API_ORIGIN}/login/state.json`, { headers: { cookie: jar.toString() }, cache: "no-store" });
  const s = (r.ok ? await r.json() : {}) as { signed_in?: boolean; google?: boolean; invite_only?: boolean };
  if (s.signed_in) redirect(next);
  const error = typeof q.error === "string" ? q.error.slice(0, 200) : undefined;
  return <LegacyPage doc={loginPage({ next, error, google: !!s.google, inviteOnly: !!s.invite_only })} />;
}
