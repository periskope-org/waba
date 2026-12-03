import { AskButton } from "@/components/console/ask";
import { EmptyState } from "@/components/console/empty-state";
import { SetupCard } from "@/components/console/home/setup-card";
import { NumbersTable } from "@/components/console/numbers-table";
import { PageHeader } from "@/components/console/page-header";
import { Section } from "@/components/console/section";
import { Stat, Stats } from "@/components/console/stat";
import { api } from "@/lib/api";
import { num } from "@/lib/format";
import type { Home } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ArrowRight, CheckCircle2, Phone } from "lucide-react";
import Link from "next/link";

export const metadata = { title: "Home" };

const SCOPE = { sending: "Sending", marketing: "Marketing messages", templates: "Template creation" } as const;

/** A KPI strip, then two columns: what needs a look and the numbers on the left, setup and suggested asks on the right. */
export default async function HomePage() {
  const h = await api<Home>("/home", { next: "/app" });
  const alerts = [
    ...h.restrictions.map((r) => ({
      key: `r-${r.scope}`,
      bad: true,
      title: `${SCOPE[r.scope]} restricted`,
      text: r.reason ?? "",
      href: undefined as string | undefined,
    })),
    ...h.warnings.map((w) => ({
      key: w.key,
      bad: w.severity === "critical",
      title: w.title,
      text: w.what_to_do,
      href: w.phone_number_id ? `/app/numbers/${w.phone_number_id}` : undefined,
    })),
    ...h.webhooks.failing.slice(0, 2).map((e) => ({
      key: e.id,
      bad: e.status === "disabled",
      title: `Webhook ${e.host} ${e.status === "disabled" ? "was disabled" : "is failing"}`,
      text: e.status === "disabled" ? (e.disabled_reason ?? "It failed too many times in a row.") : `${e.consecutive_failures} failed deliveries in a row.`,
      href: "/app/webhooks",
    })),
  ];
  const t = h.totals_24h;
  const failRate = t.sent ? (t.failed / t.sent) * 100 : 0;

  return (
    <>
      <PageHeader title="Home" description={`${h.workspace.name} · ${h.numbers.length} number${h.numbers.length === 1 ? "" : "s"} · last 24 hours`} />

      <Stats className="mb-8">
        <Stat label="Sent" value={num(t.sent)} />
        <Stat label="Received" value={num(t.received)} />
        <Stat
          label="Failed"
          value={<span className={cn(t.failed > 0 && "text-destructive")}>{num(t.failed)}</span>}
          hint={
            t.failed > 0 ? (
              <Link href="/app/logs?status=failed" className="hover:text-foreground hover:underline">
                {failRate.toFixed(1)}% of sent · see failures
              </Link>
            ) : (
              "None"
            )
          }
        />
        <Stat
          label="Webhooks"
          value={
            <span>
              {h.webhooks.healthy}
              <span className="text-base text-muted-foreground">/{h.webhooks.total}</span>
            </span>
          }
          hint={h.webhooks.total ? "healthy" : "None set up"}
        />
      </Stats>

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
        <div className="min-w-0 space-y-8">
          <Section title="Needs a look">
            <ul className="divide-y rounded-xl border">
              {alerts.length ? (
                alerts.map((a) => {
                  const row = (
                    <>
                      <span className={cn("mt-1.5 size-2 shrink-0 rounded-full", a.bad ? "bg-destructive" : "bg-warning")} />
                      <span className="min-w-0 flex-1">
                        <span className="block text-sm font-medium">{a.title}</span>
                        <span className="line-clamp-2 text-sm text-muted-foreground">{a.text}</span>
                      </span>
                      {a.href && <ArrowRight className="mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" />}
                    </>
                  );
                  return (
                    <li key={a.key}>
                      {a.href ? (
                        <Link href={a.href} className="group flex gap-3 px-4 py-3 hover:bg-muted/50">
                          {row}
                        </Link>
                      ) : (
                        <div className="flex gap-3 px-4 py-3">{row}</div>
                      )}
                    </li>
                  );
                })
              ) : (
                <li className="flex items-center gap-3 px-4 py-3 text-sm text-muted-foreground">
                  <CheckCircle2 className="size-4 text-brand" />
                  Nothing needs a look. Numbers and webhooks are healthy.
                </li>
              )}
            </ul>
          </Section>

          <Section
            title="Numbers"
            action={
              h.numbers.length > 0 && (
                <Link href="/app/numbers" className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline">
                  All numbers
                </Link>
              )
            }
          >
            {h.numbers.length ? (
              <NumbersTable numbers={h.numbers} />
            ) : (
              <EmptyState
                icon={Phone}
                title="No WhatsApp numbers yet"
                description="Ask your agent to connect one. You'll log in with Facebook and pick a new number, or keep your WhatsApp Business app number."
                action={<AskButton prompt="Connect a WhatsApp number to this workspace.">Ask agent to connect a number</AskButton>}
              />
            )}
          </Section>
        </div>

        <aside className="min-w-0 space-y-8">
          {!h.setup.complete && <SetupCard setup={h.setup} />}
          {h.suggestions.length > 0 && (
            <Section title="Ask the assistant">
              <div className="flex flex-col gap-1.5">
                {h.suggestions.map((s) => (
                  <AskButton
                    key={s.text}
                    prompt={s.text}
                    variant="outline"
                    size="sm"
                    className="h-auto w-full justify-start py-2 text-left font-normal whitespace-normal [&_svg]:mt-0.5 [&_svg]:self-start [&_svg]:text-brand"
                  >
                    {s.text}
                  </AskButton>
                ))}
              </div>
            </Section>
          )}
        </aside>
      </div>
    </>
  );
}
