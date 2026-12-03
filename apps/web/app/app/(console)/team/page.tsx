import { AskButton } from "@/components/console/ask";
import { PageHeader } from "@/components/console/page-header";
import { Section } from "@/components/console/section";
import { MembersTable } from "@/components/console/team/members-table";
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
        action={t.can_manage ? <AskButton prompt="Invite a new team member">Invite member</AskButton> : undefined}
      />
      <div className="space-y-10">
        <MembersTable members={t.members} />
        <Section title="Roles">
          <dl className="divide-y rounded-xl border text-sm">
            <div className="grid gap-1 px-4 py-3 sm:grid-cols-[8rem_1fr] sm:gap-4">
              <dt className="font-medium">Owner</dt>
              <dd className="text-muted-foreground">Everything an admin can do. There’s one owner, and they can’t be removed.</dd>
            </div>
            {t.roles.map((r) => (
              <div key={r.role} className="grid gap-1 px-4 py-3 sm:grid-cols-[8rem_1fr] sm:gap-4">
                <dt className="font-medium capitalize">{r.role}</dt>
                <dd className="text-muted-foreground">{r.description}</dd>
              </div>
            ))}
          </dl>
        </Section>
      </div>
    </>
  );
}
