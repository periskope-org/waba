"use client";

import { NumbersTable } from "@/components/console/numbers-table";
import { Input } from "@/components/ui/input";
import type { NumberRow } from "@/lib/types";
import { Search } from "lucide-react";
import { useState } from "react";

/** Every number, filtered as you type by name, phone number, ID or WhatsApp account. */
export function NumbersSearch({ numbers }: { numbers: NumberRow[] }) {
  const [q, setQ] = useState("");
  const needle = q.trim().toLowerCase();
  const digits = needle.replace(/\D/g, "");
  const shown = needle
    ? numbers.filter(
        (n) =>
          [n.verified_name, n.display_phone_number, n.phone_number_id, n.waba?.name].some((v) => v?.toLowerCase().includes(needle)) ||
          (digits.length > 2 && (n.display_phone_number ?? "").replace(/\D/g, "").includes(digits)),
      )
    : numbers;
  return (
    <div className="space-y-3">
      <div className="relative">
        <Search className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name or number" className="pl-9" aria-label="Search numbers" />
      </div>
      {shown.length ? (
        <NumbersTable numbers={shown} />
      ) : (
        <p className="rounded-xl border px-4 py-8 text-center text-sm text-muted-foreground">No number matches “{q.trim()}”.</p>
      )}
    </div>
  );
}
