"use client";

import { Search } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { num } from "@/lib/format";
import type { SuppressionReason } from "@/lib/types";
import { REASON_LABEL } from "./labels";

export function DncFilters({ q, reason, counts, total }: { q: string; reason: string; counts: Record<SuppressionReason, number>; total: number }) {
  const router = useRouter();
  const path = usePathname();
  const [text, setText] = useState(q);
  const go = (next: { q?: string; reason?: string }) => {
    const p = new URLSearchParams();
    const nq = next.q ?? text;
    const nr = next.reason ?? reason;
    if (nq.trim()) p.set("q", nq.trim());
    if (nr && nr !== "all") p.set("reason", nr);
    router.push(p.size ? `${path}?${p}` : path);
  };
  return (
    <div className="flex flex-wrap gap-2">
      <form
        className="relative min-w-48 flex-1 sm:max-w-xs"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          go({});
        }}
      >
        <Search className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" />
        <Input
          type="search"
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            if (!e.target.value && q) go({ q: "" });
          }}
          placeholder="Look up a number"
          aria-label="Look up a number"
          className="pl-8"
        />
      </form>
      <Select value={reason || "all"} onValueChange={(v) => go({ reason: v })}>
        <SelectTrigger aria-label="Reason" className="w-52">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          <SelectItem value="all">All reasons ({num(total)})</SelectItem>
          {(Object.keys(REASON_LABEL) as SuppressionReason[]).map((r) => (
            <SelectItem key={r} value={r}>
              {REASON_LABEL[r]} ({num(counts[r] ?? 0)})
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
