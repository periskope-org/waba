"use client";

import { ConfirmDialog } from "@/components/console/confirm-dialog";
import { RowMenu } from "@/components/console/row-menu";
import { StatusDot } from "@/components/console/status";
import { Badge } from "@/components/ui/badge";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { mutate } from "@/lib/mutate";
import type { Member } from "@/lib/types";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { When } from "@/components/console/when";

const ROLE = { owner: "Owner", admin: "Admin", member: "Member" } as const;

/**
 * One-click changes to a person are direct (the same calls as the team_* MCP tools).
 * Inviting someone needs an email and a role, so that goes through the agent from the page header.
 */
export function MembersTable({ members }: { members: Member[] }) {
  const router = useRouter();
  const [removing, setRemoving] = useState<Member | null>(null);

  const run = async (fn: () => Promise<unknown>, done: string) => {
    try {
      await fn();
      toast.success(done);
      router.refresh();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const removeCopy = (m: Member) =>
    m.you
      ? { title: "Leave this workspace?", description: "You lose access right away. An admin can invite you back.", label: "Leave workspace" }
      : m.pending
        ? { title: `Cancel the invite for ${m.email}?`, description: "The link in their email stops working.", label: "Cancel invite" }
        : { title: `Remove ${m.email}?`, description: "They lose access to this workspace right away. You can invite them again later.", label: "Remove" };

  return (
    <>
      <div className="rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Email</TableHead>
              <TableHead className="text-center">Role</TableHead>
              <TableHead className="text-center @max-lg:hidden">Joined</TableHead>
              <TableHead className="w-12 pr-4" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {members.map((m) => {
              const resend = m.pending && m.can_change_role;
              const actions = m.can_change_role || m.can_remove || resend;
              const next = m.role === "admin" ? "member" : "admin";
              return (
                <TableRow key={m.id}>
                  <TableCell className="max-w-0 pl-4 sm:max-w-none">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-medium">{m.email}</span>
                      {m.you && <Badge variant="secondary">You</Badge>}
                    </div>
                  </TableCell>
                  <TableCell className="text-center">{ROLE[m.role]}</TableCell>
                  <TableCell className="text-center text-muted-foreground @max-lg:hidden">
                    {m.pending ? <StatusDot tone="info">Invite pending</StatusDot> : <When at={m.joined_at} />}
                  </TableCell>
                  <TableCell className="pr-4 text-right">
                    {actions && (
                      <RowMenu label={`Actions for ${m.email}`}>
                        {resend && (
                          <DropdownMenuItem onSelect={() => run(() => mutate("POST", `/team/${m.id}/resend`), `Sent the invite to ${m.email} again.`)}>
                            Resend invite
                          </DropdownMenuItem>
                        )}
                        {m.can_change_role && (
                          <DropdownMenuItem
                            onSelect={() =>
                              run(() => mutate("PATCH", `/team/${m.id}`, { role: next }), `${m.email} is now ${next === "admin" ? "an admin" : "a member"}.`)
                            }
                          >
                            {next === "admin" ? "Make admin" : "Make member"}
                          </DropdownMenuItem>
                        )}
                        {(resend || m.can_change_role) && m.can_remove && <DropdownMenuSeparator />}
                        {m.can_remove && (
                          <DropdownMenuItem variant="destructive" onSelect={() => setRemoving(m)}>
                            {removeCopy(m).label}
                          </DropdownMenuItem>
                        )}
                      </RowMenu>
                    )}
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      {removing && (
        <ConfirmDialog
          open
          onOpenChange={(o) => !o && setRemoving(null)}
          title={removeCopy(removing).title}
          description={removeCopy(removing).description}
          confirmLabel={removeCopy(removing).label}
          onConfirm={async () => {
            const out = await mutate<{ left: boolean }>("DELETE", `/team/${removing.id}`);
            if (out.left) return void location.assign("/app");
            toast.success(removing.pending ? `Cancelled the invite for ${removing.email}.` : `Removed ${removing.email}.`);
            router.refresh();
          }}
        />
      )}
    </>
  );
}
