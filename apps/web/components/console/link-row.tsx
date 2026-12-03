"use client";

import { useRouter } from "next/navigation";
import { TableRow } from "@/components/ui/table";

/** A table row that opens a detail page. Keyboard users get Enter; the row is focusable. */
export function LinkRow({ href, children }: { href: string; children: React.ReactNode }) {
  const router = useRouter();
  return (
    <TableRow
      tabIndex={0}
      className="cursor-pointer"
      onClick={() => router.push(href)}
      onKeyDown={(e) => {
        if (e.key === "Enter") router.push(href);
      }}
    >
      {children}
    </TableRow>
  );
}
