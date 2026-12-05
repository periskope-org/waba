"use client";

import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { MoreHorizontal } from "lucide-react";

/** The "…" menu at the end of a table row. Children are DropdownMenuItems. */
export function RowMenu({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <span data-slot="row-menu" className="-my-1.5 inline-flex align-middle">
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <Button variant="ghost" size="icon-sm" aria-label={label}>
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-48">
          {children}
        </DropdownMenuContent>
      </DropdownMenu>
    </span>
  );
}
