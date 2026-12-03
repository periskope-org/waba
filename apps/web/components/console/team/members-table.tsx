"use client";

import { LogOut, Shield, User, UserMinus } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { ConfirmDialog } from "@/components/console/confirm-dialog";
import { RowMenu } from "@/components/console/row-menu";
import { StatusDot } from "@/components/console/status";
import { Badge } from "@/components/ui/badge";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { ago } from "@/lib/format";
import { mutate } from "@/lib/mutate";
import type { Member } from "@/lib/types";

const ROLE = { owner: "Owner", admin: "Admin", member: "Member" } as const;

export function MembersTable({ members }: { members: Member[] }) {
  const router = useRouter();
  const [removing, setRemoving] = useState<Member | null>(null);

  const setRole = async (m: Member, role: "admin" | "member") => {
    try {
      await mutate("PATCH", `/team/${m.id}`, { role });
      toast.success(`${m.email} is now ${role === "admin" ? "an admin" : "a member"}.`);
      router.refresh();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const remove = async () => {
    const m = removing!;
    const r = await mutate<{ left: boolean }>("DELETE", `/team/${m.id}`);
    if (r.left) {
      // This session no longer works for this workspace.
      location.assign("/app");
      return;
    }
    toast.success(`Removed ${m.email}.`);
    router.refresh();
  };

  return (
    <>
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
              const actions = m.can_change_role || m.can_remove;
              return (
                <TableRow key={m.id}>
                  <TableCell className="max-w-0 pl-4 sm:max-w-none">
                    <div className="flex items-center gap-2">
                      <span className="truncate font-medium">{m.email}</span>
                      {m.you && <Badge variant="secondary">You</Badge>}
                    </div>
                  </TableCell>
                  <TableCell>{ROLE[m.role]}</TableCell>
                  <TableCell className="text-muted-foreground max-sm:hidden">{m.pending ? <StatusDot tone="info">Invite pending</StatusDot> : ago(m.joined_at)}</TableCell>
                  <TableCell className="pr-4 text-right">
                    {actions && (
                      <RowMenu label={`Actions for ${m.email}`}>
                        {m.can_change_role &&
                          (m.role === "admin" ? (
                            <DropdownMenuItem onSelect={() => setRole(m, "member")}>
                              <User />
                              Make member
                            </DropdownMenuItem>
                          ) : (
                            <DropdownMenuItem onSelect={() => setRole(m, "admin")}>
                              <Shield />
                              Make admin
                            </DropdownMenuItem>
                          ))}
                        {m.can_change_role && m.can_remove && <DropdownMenuSeparator />}
                        {m.can_remove && (
                          <DropdownMenuItem variant="destructive" onSelect={() => setRemoving(m)}>
                            {m.you ? <LogOut /> : <UserMinus />}
                            {m.you ? "Leave workspace" : m.pending ? "Cancel invite" : "Remove"}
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
      <ConfirmDialog
        open={!!removing}
        onOpenChange={(o) => !o && setRemoving(null)}
        title={removing?.you ? "Leave this workspace?" : removing?.pending ? `Cancel the invite for ${removing?.email}?` : `Remove ${removing?.email}?`}
        description={
          removing?.you
            ? "You lose access straight away. An admin will have to invite you again."
            : "They lose access to this workspace straight away. You can invite them again later."
        }
        confirmLabel={removing?.you ? "Leave workspace" : removing?.pending ? "Cancel invite" : "Remove"}
        onConfirm={remove}
      />
    </>
  );
}
