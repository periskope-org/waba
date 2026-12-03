import { AskButton } from "@/components/console/ask";
import { NextCards } from "@/components/console/home/next-cards";
import { NumbersSearch } from "@/components/console/home/numbers-search";
import { PageHeader } from "@/components/console/page-header";
import { Section } from "@/components/console/section";
import { api } from "@/lib/api";
import type { Home } from "@/lib/types";
import { ArrowRight, Phone } from "lucide-react";
import Link from "next/link";

export const metadata = { title: "Home" };

/**
 * Two things: your numbers (searchable), and on the right what to do next. The right column is worked out
 * fresh on every load (something wrong, the next setup step, something to try) and every card opens the assistant.
 */
export default async function HomePage() {
  const h = await api<Home>("/home", { next: "/app" });
  const n = h.numbers.length;

  return (
    <>
      <PageHeader title="Home" description={n ? `${h.workspace.name} · ${n} number${n === 1 ? "" : "s"}` : h.workspace.name} />
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="min-w-0">
          {n ? (
            <Section
              title="Numbers"
              action={
                <Link href="/app/numbers" className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
                  Manage
                </Link>
              }
            >
              <NumbersSearch numbers={h.numbers} />
            </Section>
          ) : (
            <FirstRun />
          )}
        </div>
        {h.suggestions.length > 0 && (
          <aside className="min-w-0">
            <Section title="For you">
              <NextCards items={h.suggestions} />
            </Section>
          </aside>
        )}
      </div>
    </>
  );
}

/** Nothing connected yet: one clear thing to do, and the assistant does it with you. */
function FirstRun() {
  return (
    <div className="rounded-xl border bg-muted/30 px-6 py-12 text-center sm:px-12">
      <span className="mx-auto flex size-12 items-center justify-center rounded-xl border bg-background">
        <Phone className="size-5 text-brand" />
      </span>
      <h2 className="mt-5 text-lg font-semibold tracking-tight">Connect your first WhatsApp number</h2>
      <p className="mx-auto mt-2 max-w-md text-sm text-muted-foreground">
        The assistant walks you through it: you log in with Facebook, then pick a new number or keep the one on your WhatsApp Business app. It takes about five
        minutes.
      </p>
      <div className="mt-6 flex flex-wrap justify-center gap-2">
        <AskButton prompt="Connect a new WhatsApp number to my waba.cloud account.">Connect a number</AskButton>
        <AskButton variant="outline" prompt="Connect my existing WhatsApp Business app number and keep using the app.">
          Keep my WhatsApp Business app
        </AskButton>
      </div>
      <Link href="/app/mcp" className="mt-6 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
        Or set it up from Claude, ChatGPT or Cursor
        <ArrowRight className="size-3.5" />
      </Link>
    </div>
  );
}
