"use client";

import { ChevronRight, Phone, Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { IconTile, type TileTone } from "@/components/console/icon-tile";
import { numberStatus, quality, StatusChip } from "@/components/console/status";
import { num } from "@/lib/format";
import type { NumberRow } from "@/lib/types";
import { cn } from "@/lib/utils";

const needsLook = (n: NumberRow) => numberStatus(n.status)[0] !== "ok" || n.quality_rating === "YELLOW" || n.quality_rating === "RED" || !!n.marketing_paused_reason;

type Filter = "all" | "attention" | "ok";

/** Every number as a row: who it is, whether it's healthy, and today's traffic. Search and filter pills on top. */
export function NumbersSearch({ numbers }: { numbers: NumberRow[] }) {
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const needle = q.trim().toLowerCase();
  const digits = needle.replace(/\D/g, "");
  const attention = numbers.filter(needsLook);
  const shown = numbers
    .filter((n) => (filter === "attention" ? needsLook(n) : filter === "ok" ? !needsLook(n) : true))
    .filter(
      (n) =>
        !needle ||
        [n.verified_name, n.display_phone_number, n.phone_number_id, n.waba?.name].some((v) => v?.toLowerCase().includes(needle)) ||
        (digits.length > 2 && (n.display_phone_number ?? "").replace(/\D/g, "").includes(digits)),
    );
  const pills: [Filter, string, number][] = [
    ["all", "All", numbers.length],
    ["attention", "Needs a look", attention.length],
    ["ok", "Healthy", numbers.length - attention.length],
  ];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <label className="flex h-9 min-w-56 flex-1 items-center gap-2 rounded-lg bg-muted px-3 focus-within:bg-background focus-within:ring-1 focus-within:ring-ring">
          <Search className="size-4 text-subtle" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Search by name or number"
            aria-label="Search numbers"
            className="h-full min-w-0 flex-1 bg-transparent text-[13px] outline-none placeholder:text-subtle"
          />
        </label>
        <div className="flex gap-1">
          {pills.map(([k, label, count]) => (
            <button
              key={k}
              type="button"
              onClick={() => setFilter(k)}
              aria-pressed={filter === k}
              className={cn(
                "h-7 rounded-full px-2.5 text-xs font-medium transition-colors",
                filter === k ? "bg-foreground text-background" : "bg-muted text-secondary-foreground hover:bg-accent",
              )}
            >
              {label} <span className="font-normal opacity-70">{count}</span>
            </button>
          ))}
        </div>
      </div>

      {shown.length ? (
        <ul className="overflow-hidden rounded-xl border bg-background">
          {shown.map((n) => {
            const [st, stLabel] = numberStatus(n.status);
            const [qt, qLabel] = quality(n.quality_rating);
            const tone: TileTone = st === "bad" || qt === "bad" ? "bad" : st === "warn" || qt === "warn" ? "warn" : st === "ok" ? "brand" : "muted";
            return (
              <li key={n.id} className="border-b last:border-0">
                <Link href={`/app/numbers/${n.phone_number_id}`} className="group flex items-center gap-3 px-4 py-3 transition-colors hover:bg-muted/60">
                  <IconTile icon={Phone} tone={tone} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-semibold">{n.verified_name ?? n.display_phone_number ?? n.phone_number_id}</p>
                    <p className="truncate text-[13px] text-muted-foreground">
                      {n.display_phone_number} · {n.mode === "coexistence" ? "Business app" : "Cloud API"}
                    </p>
                  </div>
                  <div className="hidden items-center gap-1.5 sm:flex">
                    <StatusChip tone={st}>{stLabel}</StatusChip>
                    {n.quality_rating && <StatusChip tone={qt}>{qLabel} quality</StatusChip>}
                  </div>
                  <dl className="hidden w-44 grid-cols-3 text-right md:grid">
                    {(
                      [
                        ["Sent", n.sent_24h, ""],
                        ["Recd", n.received_24h, ""],
                        ["Failed", n.failed_24h, n.failed_24h > 0 ? "text-danger-foreground" : ""],
                      ] as const
                    ).map(([l, v, c]) => (
                      <div key={l}>
                        <dd className={cn("text-sm font-semibold tabular-nums", c)}>{num(v)}</dd>
                        <dt className="text-[11px] text-subtle">{l}</dt>
                      </div>
                    ))}
                  </dl>
                  <ChevronRight className="size-4 shrink-0 text-subtle transition-transform group-hover:translate-x-0.5" />
                </Link>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="rounded-xl border px-4 py-8 text-center text-sm text-muted-foreground">
          {needle ? `No number matches “${q.trim()}”.` : "Nothing here."}
        </p>
      )}
      <p className="text-[11px] text-subtle">Sent, received and failed are for the last 24 hours.</p>
    </div>
  );
}
