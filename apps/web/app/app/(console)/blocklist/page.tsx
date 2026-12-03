import { ShieldOff } from "lucide-react";
import Link from "next/link";
import { AskButton } from "@/components/console/ask";
import { EntriesTable } from "@/components/console/dnc/entries-table";
import { DncFilters } from "@/components/console/dnc/filters";
import { actorLabel } from "@/components/console/dnc/labels";
import { EmptyState } from "@/components/console/empty-state";
import { PageHeader } from "@/components/console/page-header";
import { Section } from "@/components/console/section";
import { Stat, Stats } from "@/components/console/stat";
import { Button } from "@/components/ui/button";
import { api } from "@/lib/api";
import { ago, num } from "@/lib/format";
import type { Suppressions } from "@/lib/types";

export const metadata = { title: "Blocklist" };

export default async function BlocklistPage({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const sp = await searchParams;
  const q = sp.q?.trim() ?? "";
  const reason = sp.reason ?? "";
  const qs = (extra: Record<string, string>) => {
    const p = new URLSearchParams({ ...(q ? { q } : {}), ...(reason ? { reason } : {}), ...extra });
    return p.size ? `?${p}` : "";
  };
  const s = await api<Suppressions>(`/suppressions${qs(sp.before ? { before: sp.before } : {})}`, { next: "/app/blocklist" });
  const filtered = !!(q || reason);

  return (
    <>
      <PageHeader
        title="Blocklist"
        description="People your numbers won’t message. Shared by every number in this workspace."
        action={s.can_manage ? <AskButton prompt="Add numbers to the blocklist. Ask me for the numbers and where the list came from.">Add numbers</AskButton> : undefined}
      />
      <div className="space-y-10">
        <Stats>
          <Stat label="On the list" value={num(s.total)} />
          <Stat label="Asked to stop" value={num(s.counts.opted_out)} />
          <Stat label="Blocked or complained" value={num(s.counts.blocked + s.counts.complaint)} />
          <Stat label="Imported or added" value={num(s.counts.imported + s.counts.manual)} />
        </Stats>

        <div className="space-y-4">
          <p className="text-sm text-muted-foreground">
            People who reply STOP or turn off your marketing are added automatically, and taken off if they reply START. Replies to people who message you first are always allowed.
          </p>
          <DncFilters key={`${q}|${reason}`} q={q} reason={reason} counts={s.counts} total={s.total} />
          {s.entries.length ? (
            <EntriesTable entries={s.entries} canManage={s.can_manage} />
          ) : (
            <EmptyState
              icon={ShieldOff}
              title={filtered ? "No matches" : "Nobody on the list yet"}
              description={filtered ? "Try another number or reason." : "People who reply STOP land here automatically. Your agent can import your existing unsubscribe list."}
              action={filtered || !s.can_manage ? undefined : <AskButton prompt="Import my existing unsubscribe list into the blocklist." variant="outline">Ask agent to import a list</AskButton>}
            />
          )}
          {(sp.before || s.next_before) && (
            <div className="flex justify-end gap-2">
              {sp.before && (
                <Button variant="outline" size="sm" asChild>
                  <Link href={`/app/blocklist${qs({})}`}>Newest</Link>
                </Button>
              )}
              {s.next_before && (
                <Button variant="outline" size="sm" asChild>
                  <Link href={`/app/blocklist${qs({ before: s.next_before })}`}>Older</Link>
                </Button>
              )}
            </div>
          )}
        </div>

        {s.recent_overrides.length > 0 && (
          <Section
            title="Recent overrides"
            action={
              <Link href="/app/logs/activity" className="text-sm text-muted-foreground underline underline-offset-4">
                Activity
              </Link>
            }
          >
            <p className="text-sm text-muted-foreground">Messages sent to people on this list anyway. Repeated overrides lower your quality rating and can get a number blocked.</p>
            <ul className="divide-y rounded-xl border text-sm">
              {s.recent_overrides.map((o) => (
                <li key={o.id} className="flex items-center justify-between gap-4 px-4 py-3">
                  <span className="min-w-0 truncate">
                    <span className="font-medium">{actorLabel(o.actor)}</span>
                    {typeof o.detail?.reason === "string" && <span className="text-muted-foreground"> · “{o.detail.reason}”</span>}
                  </span>
                  <span className="shrink-0 text-muted-foreground">{ago(o.created_at)}</span>
                </li>
              ))}
            </ul>
          </Section>
        )}
      </div>
    </>
  );
}
