"use client";

import { useRouter } from "next/navigation";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { num } from "@/lib/format";
import type { NumberRow } from "@/lib/types";
import { numberStatus, quality, StatusDot } from "./status";

/** Every number with its health and today's traffic. With no numbers, one row says so and holds `empty`. */
export function NumbersTable({ numbers, empty }: { numbers: NumberRow[]; empty?: React.ReactNode }) {
  const router = useRouter();
  return (
    <div className="rounded-xl border">
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead className="pl-4">Number</TableHead>
            <TableHead className="max-sm:pr-4">Status</TableHead>
            <TableHead className="max-sm:hidden">Quality</TableHead>
            <TableHead className="text-right max-sm:hidden">Received · 24h</TableHead>
            <TableHead className="pr-4 text-right max-sm:hidden">Sent · 24h</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {!numbers.length && (
            <TableRow className="hover:bg-transparent">
              <TableCell colSpan={5} className="py-14 text-center whitespace-normal">
                <p className="font-medium">No numbers connected</p>
                <p className="mx-auto mt-1 mb-5 max-w-sm text-[13px] text-muted-foreground">
                  Log in with Facebook, pick your business and verify the number. About 5 minutes.
                </p>
                {empty}
              </TableCell>
            </TableRow>
          )}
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
                <TableCell className="max-sm:pr-4">
                  <StatusDot tone={st}>{stLabel}</StatusDot>
                </TableCell>
                <TableCell className="max-sm:hidden">
                  <StatusDot tone={q}>{qLabel}</StatusDot>
                </TableCell>
                <TableCell className="text-right tabular-nums max-sm:hidden">{num(n.received_24h)}</TableCell>
                <TableCell className="pr-4 text-right tabular-nums max-sm:hidden">{num(n.sent_24h)}</TableCell>
              </TableRow>
            );
          })}
        </TableBody>
      </Table>
    </div>
  );
}
