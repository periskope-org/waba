import { SessionsTable } from "@/components/console/account/sessions";
import { AskButton } from "@/components/console/ask";
import { Detail, Details } from "@/components/console/details";
import { PageHeader } from "@/components/console/page-header";
import { Section } from "@/components/console/section";
import { api } from "@/lib/api";
import { dateTime } from "@/lib/format";
import type { Account } from "@/lib/types";

export const metadata = { title: "Account" };

const ROLE = { owner: "Owner", admin: "Admin", member: "Member" } as const;

export default async function AccountPage() {
  const a = await api<Account>("/account", { next: "/app/account" });
  const others = a.sessions.filter((s) => !s.current).length;
  return (
    <>
      <PageHeader title="Account" description={a.user.email} />
      <div className="space-y-10">
        <Section title="Profile">
          <Details>
            <Detail label="Name">{a.user.name ?? <span className="text-muted-foreground">Not set</span>}</Detail>
            <Detail label="Email">{a.user.email}</Detail>
            <Detail label="Workspace">{a.workspace.name}</Detail>
            <Detail label="Role">{ROLE[a.user.role]}</Detail>
            {a.workspace.owner_email && <Detail label="Owner">{a.workspace.owner_email}</Detail>}
            <Detail label="Created">{dateTime(a.workspace.created_at)}</Detail>
          </Details>
        </Section>

        <Section
          title="Sessions"
          action={
            others > 0 ? (
              <AskButton prompt="Sign me out of every other session, but keep this browser signed in." variant="outline" size="sm">
                Sign out other sessions
              </AskButton>
            ) : undefined
          }
        >
          <SessionsTable sessions={a.sessions} />
        </Section>
      </div>
    </>
  );
}
