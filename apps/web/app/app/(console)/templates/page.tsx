import { AlertTriangle, FileText, Phone } from "lucide-react";
import Link from "next/link";
import { AskButton } from "@/components/console/ask";
import { EmptyState } from "@/components/console/empty-state";
import { FilterBar } from "@/components/console/filter-bar";
import { PageHeader } from "@/components/console/page-header";
import { TemplatesTable } from "@/components/console/templates/templates-table";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { api } from "@/lib/api";
import { one, type SearchParams, withQuery } from "@/lib/params";
import type { Templates } from "@/lib/types";

export const metadata = { title: "Templates" };

const STATUSES = [
  ["APPROVED", "Approved"],
  ["PENDING", "In review"],
  ["REJECTED", "Rejected"],
  ["PAUSED", "Paused"],
  ["DISABLED", "Disabled"],
] as const;
const CATEGORIES = [
  ["MARKETING", "Marketing"],
  ["UTILITY", "Utility"],
  ["AUTHENTICATION", "Authentication"],
] as const;

const CREATE = "Create a new WhatsApp message template. Ask me what it's for, draft it, check it against Meta's rules, and submit it for review when I agree.";

export default async function TemplatesPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const f = { status: one(sp.status), category: one(sp.category), q: one(sp.q) };
  const t = await api<Templates>(withQuery("/templates", f), { next: "/app/templates" });
  const filtered = Object.values(f).some(Boolean);

  return (
    <>
      <PageHeader title="Templates" description="Messages Meta has approved for starting conversations. Every number on a WhatsApp account shares its templates." action={t.wabas.length ? <AskButton prompt={CREATE}>Create a template</AskButton> : undefined} />
      <div className="space-y-4">
        {t.unavailable.map((u) => (
          <Alert key={u.waba_id}>
            <AlertTriangle />
            <AlertTitle>Couldn’t refresh templates for {u.name ?? u.waba_id} from Meta</AlertTitle>
            <AlertDescription>Showing the last copy we have, so statuses may be out of date. {u.message}</AlertDescription>
          </Alert>
        ))}

        {!t.wabas.length ? (
          <EmptyState
            icon={Phone}
            title="Connect a number first"
            description={
              <>
                Templates live on a WhatsApp account. Once you have a{" "}
                <Link href="/app/numbers" className="underline underline-offset-4">
                  number
                </Link>
                , the assistant can write and submit them.
              </>
            }
          />
        ) : (
          <>
            {(t.total > 0 || filtered) && (
              <FilterBar
                values={f}
                fields={[
                  { kind: "select", name: "status", label: "Status", all: "Any status", options: STATUSES },
                  { kind: "select", name: "category", label: "Category", all: "Any category", options: CATEGORIES },
                  { kind: "input", name: "q", label: "Name", placeholder: "Search by name" },
                ]}
              />
            )}
            {t.templates.length ? (
              <TemplatesTable templates={t.templates} />
            ) : (
              <EmptyState
                icon={FileText}
                title={filtered ? "No matches" : "No templates yet"}
                description={filtered ? "Try another status, category or name." : "You need an approved template to message people who haven’t written to you in the last 24 hours. Your agent drafts one, checks it and submits it to Meta."}
              />
            )}
          </>
        )}
      </div>
    </>
  );
}
