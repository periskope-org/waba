import { NameForm } from "@/components/console/name-form";
import { PageHeader } from "@/components/console/page-header";
import { Section } from "@/components/console/section";
import { Invite } from "@/components/console/team/invite";
import { MembersTable } from "@/components/console/team/members-table";
import { Card, CardContent } from "@/components/ui/card";
import { api } from "@/lib/api";
import type { Me, Team } from "@/lib/types";

export const metadata = { title: "Team" };

export default async function TeamPage() {
  const [t, me] = await Promise.all([api<Team>("/team", { next: "/app/team" }), api<Me>("/me")]);
  const pending = t.members.filter((m) => m.pending).length;
  return (
    <>
      <PageHeader
        title="Team"
        description={`${t.members.length} ${t.members.length === 1 ? "person" : "people"} in ${me.workspace.name}${pending ? ` · ${pending} invite${pending === 1 ? "" : "s"} pending` : ""}`}
        action={t.can_manage ? <Invite roles={t.roles} /> : undefined}
      />
      <div className="space-y-10">
        <MembersTable members={t.members} />
        {t.can_manage && (
          <Section title="Workspace">
            <Card>
              <CardContent>
                <NameForm label="Workspace name" path="/workspace/rename" value={me.workspace.name} />
              </CardContent>
            </Card>
          </Section>
        )}
      </div>
    </>
  );
}
