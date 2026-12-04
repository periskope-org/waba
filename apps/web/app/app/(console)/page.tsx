import { AddNumber, ConnectFirstNumber, ConnectProvider } from "@/components/console/home/connect-number";
import { Notices } from "@/components/console/home/notices";
import { OpenAssistant } from "@/components/console/home/open-assistant";
import { NumbersTable } from "@/components/console/numbers-table";
import { PageHeader } from "@/components/console/page-header";
import { Section } from "@/components/console/section";
import { api } from "@/lib/api";
import type { Home } from "@/lib/types";

export const metadata = { title: "Home" };

/**
 * Notices that need a person (from waba.cloud's checks, Meta, or any AI agent), then the numbers. With no
 * numbers, the table says so and holds the one button: connect a number, which opens Meta's signup directly. The assistant is the right column.
 */
export default async function HomePage() {
  const h = await api<Home>("/home", { next: "/app" });
  const n = h.numbers.length;

  return (
    <ConnectProvider config={h.can_connect ? h.connect : null}>
      <OpenAssistant />
      <PageHeader title="Home" description={n ? `${h.workspace.name} · ${n} number${n === 1 ? "" : "s"}` : h.workspace.name} />
      <div className="max-w-5xl space-y-8">
        <Notices notices={h.notices} />
        <Section title="Numbers" action={n > 0 && h.can_connect ? <AddNumber /> : undefined}>
          <NumbersTable
            numbers={h.numbers}
            empty={h.can_connect ? <ConnectFirstNumber /> : <p className="text-[13px] text-muted-foreground">Ask an owner or admin to connect one.</p>}
          />
        </Section>
      </div>
    </ConnectProvider>
  );
}
