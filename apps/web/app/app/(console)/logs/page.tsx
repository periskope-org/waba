import { MessageSquare } from "lucide-react";
import { EmptyState } from "@/components/console/empty-state";
import { FilterBar } from "@/components/console/filter-bar";
import { LogsHeader } from "@/components/console/logs-header";
import { MessagesTable } from "@/components/console/messages-table";
import { Pager } from "@/components/console/pager";
import { api } from "@/lib/api";
import { one, type SearchParams, withQuery } from "@/lib/params";
import type { MessagesPage } from "@/lib/types";

export const metadata = { title: "Logs" };

const DIRECTIONS = [
  ["in", "Received"],
  ["out", "Sent by API"],
  ["echo", "Sent from the app"],
] as const;
const STATUSES = [
  ["accepted", "Accepted"],
  ["sent", "Sent"],
  ["delivered", "Delivered"],
  ["read", "Read"],
  ["failed", "Failed"],
  ["received", "Received"],
] as const;

export default async function MessagesLogPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const f = { number: one(sp.number), direction: one(sp.direction), status: one(sp.status), contact: one(sp.contact) };
  const before = one(sp.before);
  const page = await api<MessagesPage>(withQuery("/messages", { ...f, before }), { next: "/app/logs" });
  // The filter accepts our id or Meta's; show the select with Meta's.
  const number = page.numbers.find((n) => n.id === f.number || n.phone_number_id === f.number)?.phone_number_id ?? f.number;
  const filtered = Object.values(f).some(Boolean);

  return (
    <>
      <LogsHeader active="messages" />
      <div className="space-y-4">
        <FilterBar
          values={{ ...f, number }}
          fields={[
            ...(page.numbers.length > 1 || number
              ? [{ kind: "select" as const, name: "number", label: "Number", all: "All numbers", options: page.numbers.map((n) => [n.phone_number_id, n.display_phone_number ?? n.phone_number_id] as const) }]
              : []),
            { kind: "select", name: "direction", label: "Direction", all: "In and out", options: DIRECTIONS },
            { kind: "select", name: "status", label: "Status", all: "Any status", options: STATUSES },
            { kind: "input", name: "contact", label: "Contact number", placeholder: "Contact number", inputMode: "tel" },
          ]}
        />
        {page.messages.length ? (
          <MessagesTable
            messages={page.messages}
            footer={<Pager next={page.next_before ? withQuery("/app/logs", { ...f, before: page.next_before }) : null} first={before ? withQuery("/app/logs", f) : null} />}
          />
        ) : (
          <EmptyState
            icon={MessageSquare}
            title="No messages"
            description={filtered || before ? "Nothing matches these filters." : "Messages sent and received on your numbers show up here."}
          />
        )}
      </div>
    </>
  );
}
