import { EndOthers, SessionsTable } from "@/components/console/account/sessions";
import { NameForm } from "@/components/console/name-form";
import { PageHeader } from "@/components/console/page-header";
import { Section } from "@/components/console/section";
import { Card, CardContent } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { api } from "@/lib/api";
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
        <Card>
          <CardContent className="space-y-6">
            <NameForm label="Your name" path="/account/name" value={a.user.name ?? ""} placeholder="How your team sees you" />
            <Separator />
            <dl className="grid gap-4 text-sm sm:grid-cols-3">
              <div className="space-y-1">
                <dt className="text-muted-foreground">Email</dt>
                <dd className="truncate">{a.user.email}</dd>
              </div>
              <div className="space-y-1">
                <dt className="text-muted-foreground">Workspace</dt>
                <dd className="truncate">{a.workspace.name}</dd>
              </div>
              <div className="space-y-1">
                <dt className="text-muted-foreground">Role</dt>
                <dd>{ROLE[a.user.role]}</dd>
              </div>
            </dl>
          </CardContent>
        </Card>

        <Section title="Sessions" action={others > 0 ? <EndOthers count={others} /> : undefined}>
          <SessionsTable sessions={a.sessions} />
        </Section>
      </div>
    </>
  );
}
