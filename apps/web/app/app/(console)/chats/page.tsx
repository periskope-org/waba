import { MessagesSquare } from "lucide-react";
import { AskButton } from "@/components/console/ask";
import { ChatsTable } from "@/components/console/chats-table";
import { EmptyState } from "@/components/console/empty-state";
import { FilterBar } from "@/components/console/filter-bar";
import { PageHeader } from "@/components/console/page-header";
import { Pager } from "@/components/console/pager";
import { api } from "@/lib/api";
import { one, type SearchParams, withQuery } from "@/lib/params";
import type { ChatsPage } from "@/lib/types";

export const metadata = { title: "Chats" };

export default async function ChatsPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const f = { q: one(sp.q), number: one(sp.number) };
  const before = one(sp.before);
  const page = await api<ChatsPage>(withQuery("/chats", { ...f, before }), { next: "/app/chats" });
  const number = page.numbers.find((n) => n.id === f.number || n.phone_number_id === f.number)?.phone_number_id ?? f.number;
  const filtered = Object.values(f).some(Boolean);
  const open = page.chats.filter((c) => c.window_open).length;

  return (
    <>
      <PageHeader
        title="Chats"
        description={
          page.chats.length
            ? `Newest first. ${open} with the 24-hour window open${open ? ", so you can reply with any message" : ""}.`
            : "Every conversation on your numbers, newest first."
        }
        action={
          page.chats.some((c) => c.window_open) ? (
            <AskButton variant="outline" prompt="Which open chats are waiting on a reply from us? List them with what they asked.">
              Who&rsquo;s waiting on us?
            </AskButton>
          ) : undefined
        }
      />
      <div className="space-y-4">
        <FilterBar
          values={{ ...f, number }}
          fields={[
            { kind: "input", name: "q", label: "Search", placeholder: "Search by name or number", search: true },
            ...(page.numbers.length > 1 || number
              ? [{ kind: "select" as const, name: "number", label: "Number", all: "All numbers", options: page.numbers.map((n) => [n.phone_number_id, n.display_phone_number ?? n.phone_number_id] as const) }]
              : []),
          ]}
        />
        {page.chats.length ? (
          <ChatsTable
            chats={page.chats}
            showNumber={page.numbers.length > 1}
            footer={<Pager next={page.next_before ? withQuery("/app/chats", { ...f, before: page.next_before }) : null} first={before ? withQuery("/app/chats", f) : null} />}
          />
        ) : (
          <EmptyState
            icon={MessagesSquare}
            title={filtered || before ? "No chats match" : "No chats yet"}
            description={filtered || before ? "Try a different name or number." : "When someone messages one of your numbers, or you message them, the conversation shows up here."}
          />
        )}
      </div>
    </>
  );
}
