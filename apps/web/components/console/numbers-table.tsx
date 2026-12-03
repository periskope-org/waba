"use client";

import { useRouter } from "next/navigation";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { num } from "@/lib/format";
import type { NumberRow } from "@/lib/types";
import { numberStatus, quality, StatusDot } from "./status";

export function NumbersTable({ numbers }: { numbers: NumberRow[] }) {
  const router = useRouter();
  return (
    <div className="rounded-xl border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="pl-4">Number</TableHead>
            <TableHead>Status</TableHead>
            <TableHead className="max-sm:hidden">Quality</TableHead>
            <TableHead className="pr-4 text-right">Sent · 24h</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {numbers.map((n) => {
            const [st, stLabel] = numberStatus(n.status);
            const [q, qLabel] = quality(n.quality_rating);
            return (
              <TableRow key={n.id} className="cursor-pointer" onClick={() => router.push(`/app/numbers/${n.phone_number_id}`)}>
                <TableCell className="pl-4">
                  <p className="font-medium">{n.verified_name ?? n.display_phone_number ?? n.phone_number_id}</p>
                  <p className="text-xs text-muted-foreground">
                    {n.display_phone_number} · {n.mode === "coexistence" ? "Coexistence" : "Cloud API"}
                  </p>
                </TableCell>
                <TableCell>
                  <StatusDot tone={st}>{stLabel}</StatusDot>
                </TableCell>
                <TableCell className="max-sm:hidden">
                  <StatusDot tone={q}>{qLabel}</StatusDot>
                </TableCell>
                <TableCell className="pr-4 text-right tabular-nums">{num(n.sent_24h)}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
