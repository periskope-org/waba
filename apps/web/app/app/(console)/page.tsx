import { AlertTriangle, Phone } from "lucide-react";
import Link from "next/link";
import { AskButton } from "@/components/console/ask";
import { EmptyState } from "@/components/console/empty-state";
import { SetupCard } from "@/components/console/home/setup-card";
import { NumbersTable } from "@/components/console/numbers-table";
import { PageHeader } from "@/components/console/page-header";
import { Section } from "@/components/console/section";
import { Stat, Stats } from "@/components/console/stat";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { api } from "@/lib/api";
import { num } from "@/lib/format";
import type { Home } from "@/lib/types";

export const metadata = { title: "Home" };

const SCOPE = { sending: "Sending", marketing: "Marketing messages", templates: "Template creation" } as const;

export default async function HomePage() {
  const h = await api<Home>("/home", { next: "/app" });
  const alerts = [
    ...h.restrictions.map((r) => ({ key: `r-${r.scope}`, bad: true, title: `${SCOPE[r.scope]} restricted`, text: r.reason ?? "", href: undefined as string | undefined })),
    ...h.warnings.map((w) => ({ key: w.key, bad: w.severity === "critical", title: w.title, text: w.what_to_do, href: w.phone_number_id ? `/app/numbers/${w.phone_number_id}` : undefined })),
    ...h.webhooks.failing.slice(0, 2).map((e) => ({
      key: e.id,
      bad: e.status === "disabled",
      title: `Webhook ${e.host} ${e.status === "disabled" ? "was disabled" : "is failing"}`,
      text: e.status === "disabled" ? (e.disabled_reason ?? "It failed too many times in a row.") : `${e.consecutive_failures} failed deliveries in a row.`,
      href: "/app/webhooks",
    })),
  ];

  return (
    <>
      <PageHeader title="Home" description={`${h.workspace.name} · ${h.numbers.length} number${h.numbers.length === 1 ? "" : "s"}`} />
      <div className="space-y-10">
        {alerts.length > 0 && (
          <div className="space-y-2">
            {alerts.map((a) => (
              <Alert key={a.key} variant={a.bad ? "destructive" : "default"}>
                <AlertTriangle />
                <AlertTitle>{a.title}</AlertTitle>
                <AlertDescription>
                  {a.text}{" "}
                  {a.href && (
                    <Link href={a.href} className="underline underline-offset-4">
                      Details
                    </Link>
                  )}
                </AlertDescription>
              </Alert>
            ))}
          </div>
        )}

        {!h.setup.complete && <SetupCard setup={h.setup} />}

        <Stats>
          <Stat label="Sent · 24h" value={num(h.totals_24h.sent)} />
          <Stat label="Received · 24h" value={num(h.totals_24h.received)} />
          <Stat
            label="Failed · 24h"
            value={num(h.totals_24h.failed)}
            hint={
              h.totals_24h.failed > 0 ? (
                <Link href="/app/logs?status=failed" className="underline underline-offset-4">
                  See failures
                </Link>
              ) : undefined
            }
          />
        </Stats>

        {h.suggestions.length > 0 && (
          <Section title="Ask the agent">
            <div className="flex flex-wrap gap-2">
              {h.suggestions.map((s) => (
                <AskButton key={s.text} prompt={s.text} variant="outline" size="sm" className="h-auto max-w-full py-1.5 text-left whitespace-normal">
                  {s.text}
                </AskButton>
              ))}
            </div>
          </Section>
        )}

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
    </>
  );
}
