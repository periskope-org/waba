import type { Metadata } from "next";
import { LoginForm } from "@/components/site/login-form";

export const metadata: Metadata = { title: "Log in" };

const safeNext = (n: unknown) => (typeof n === "string" && /^\/app(\/[\w\-/?=&.%]*)?$/.test(n) ? n : "/app");

export default async function LoginPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  return (
    <div className="space-y-6">
      <div className="space-y-1.5">
        <h1 className="text-xl font-semibold tracking-tight">Log in to waba.cloud</h1>
        <p className="text-sm text-muted-foreground">Use your work email. New here? This sets up your workspace.</p>
      </div>
      {sp.error && <p className="rounded-md border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">{sp.error.slice(0, 200)}</p>}
      <LoginForm next={safeNext(sp.next)} />
      <p className="border-t pt-4 text-xs leading-relaxed text-muted-foreground">Working with an AI agent? Ask it to open the console for you. It can sign you in with a link.</p>
    </div>
  );
}
