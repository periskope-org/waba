import { FirstRun } from "@/components/console/home/first-run";
import { NextCards } from "@/components/console/home/next-cards";
import { NumbersSearch } from "@/components/console/home/numbers-search";
import { PageHeader } from "@/components/console/page-header";
import { Section } from "@/components/console/section";
import { api } from "@/lib/api";
import type { Home } from "@/lib/types";

export const metadata = { title: "Home" };

/**
 * Two things: your numbers, and on the right what to do next. The right column is worked out fresh on every
 * load (something wrong, the next setup step, something to try) and every card opens the assistant.
 * A workspace with no numbers gets a welcome instead: two ways to get a number live.
 */
export default async function HomePage() {
  const h = await api<Home>("/home", { next: "/app" });
  const n = h.numbers.length;

  return (
    <>
      <PageHeader
        title={n ? "Home" : "Welcome to waba.cloud"}
        description={n ? `${h.workspace.name} · ${n} number${n === 1 ? "" : "s"}` : "Let's get your first WhatsApp number live. Pick how you want to connect it."}
      />
      <div className={n || h.suggestions.some((s) => s.kind === "urgent") ? "grid gap-8 lg:grid-cols-[minmax(0,1fr)_300px]" : "max-w-3xl"}>
        <div className="min-w-0">
          {n ? (
            <Section title="Numbers">
              <NumbersSearch numbers={h.numbers} />
            </Section>
          ) : (
            <FirstRun />
          )}
        </div>
        {/* A new workspace's welcome is the next step, so the column only shows up there if something is wrong. */}
        {(n ? h.suggestions : h.suggestions.filter((s) => s.kind === "urgent")).length > 0 && (
          <aside className="min-w-0">
            <Section title="For you">
              <NextCards items={n ? h.suggestions : h.suggestions.filter((s) => s.kind === "urgent")} />
            </Section>
          </aside>
        )}
      </div>
    </>
  );
}
