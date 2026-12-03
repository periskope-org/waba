"use client";

import { AskMenuItem } from "@/components/console/ask";
import { RowMenu } from "@/components/console/row-menu";
import { StatusDot } from "@/components/console/status";
import { Badge } from "@/components/ui/badge";
import { DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ago } from "@/lib/format";
import type { Member } from "@/lib/types";

const ROLE = { owner: "Owner", admin: "Admin", member: "Member" } as const;

/** Changes to people go through the agent; the row menu says what to ask for. */
export function MembersTable({ members }: { members: Member[] }) {
  return (
    <div className="rounded-xl border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="pl-4">Email</TableHead>
            <TableHead>Role</TableHead>
            <TableHead className="max-sm:hidden">Joined</TableHead>
            <TableHead className="w-12 pr-4" />
          </TableRow>
        </TableHeader>
        <TableBody>
          {members.map((m) => {
            const resend = m.pending && m.can_change_role;
            const actions = m.can_change_role || m.can_remove || resend;
            return (
              <TableRow key={m.id}>
                <TableCell className="max-w-0 pl-4 sm:max-w-none">
                  <div className="flex items-center gap-2">
                    <span className="truncate font-medium">{m.email}</span>
                    {m.you && <Badge variant="secondary">You</Badge>}
                  </div>
                </TableCell>
                <TableCell>{ROLE[m.role]}</TableCell>
                <TableCell className="text-muted-foreground max-sm:hidden">
                  {m.pending ? <StatusDot tone="info">Invite pending</StatusDot> : ago(m.joined_at)}
                </TableCell>
                <TableCell className="pr-4 text-right">
                  {actions && (
                    <RowMenu label={`Actions for ${m.email}`}>
                      {resend && <AskMenuItem prompt={`Resend the invite to ${m.email}`}>Resend invite</AskMenuItem>}
                      {m.can_change_role && (
                        <AskMenuItem prompt={`Change ${m.email}'s role to ${m.role === "admin" ? "member" : "admin"}`}>
                          {m.role === "admin" ? "Make member" : "Make admin"}
                        </AskMenuItem>
                      )}
                      {(resend || m.can_change_role) && m.can_remove && <DropdownMenuSeparator />}
                      {m.can_remove && (
                        <AskMenuItem
                          destructive
                          prompt={
                            m.you ? "Remove me from this workspace" : m.pending ? `Cancel the invite for ${m.email}` : `Remove ${m.email} from this workspace`
                          }
                        >
                          {m.you ? "Leave workspace" : m.pending ? "Cancel invite" : "Remove"}
                        </AskMenuItem>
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
  );
}
