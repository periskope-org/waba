import type { NumberRow } from "@/lib/types";
import { cn } from "@/lib/utils";
import { ChevronRight, Phone } from "lucide-react";
import Link from "next/link";
import { numberStatus, tierLabel } from "./status";

type Tone = "ok" | "warn" | "bad" | "info" | "muted";

/** One word for how a number is doing: its connection first, then Meta's quality rating, then paused marketing. */
export function health(n: NumberRow): [Tone, string] {
  if (n.status !== "connected" && n.status !== "active") return numberStatus(n.status);
  if (n.mode === "cloud_api" && n.registered === false) return ["warn", "Needs PIN"];
  if (n.quality_rating === "RED") return ["bad", "Quality low"];
  if (n.quality_rating === "YELLOW") return ["warn", "Quality medium"];
  if (n.marketing_paused_reason) return ["warn", "Marketing paused"];
  return ["ok", "Healthy"];
}

const GLOW: Record<Tone, string> = {
  ok: "bg-success shadow-[0_0_0_3px_color-mix(in_oklab,var(--color-success)_22%,transparent)]",
  warn: "bg-warning shadow-[0_0_0_3px_color-mix(in_oklab,var(--color-warning)_22%,transparent)]",
  bad: "bg-destructive shadow-[0_0_0_3px_color-mix(in_oklab,var(--color-destructive)_22%,transparent)]",
  info: "bg-info-foreground shadow-[0_0_0_3px_color-mix(in_oklab,var(--color-info-foreground)_22%,transparent)]",
  muted: "bg-subtle",
};

export function HealthDot({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return (
    <span className="inline-flex items-center gap-2 text-[13px] font-medium whitespace-nowrap">
      <span className={cn("size-2 shrink-0 rounded-full", GLOW[tone])} />
      {children}
    </span>
  );
}

/**
 * The workspace's numbers as cards (Periskope's phone list): the number, its name and kind, and its health on
 * the right. A workspace has at most a couple, so no table. With none, `empty` takes the whole card.
 */
export function NumberList({ numbers, empty }: { numbers: NumberRow[]; empty?: React.ReactNode }) {
  if (!numbers.length) {
    return (
      <div className="flex flex-col items-center rounded-xl border bg-background px-6 py-12 text-center shadow-card">
        <span className="flex size-11 items-center justify-center rounded-xl bg-brand-soft text-brand-ink">
          <Phone className="size-5" />
        </span>
        <p className="mt-4 font-semibold">Connect your WhatsApp number</p>
        <p className="mt-1 mb-5 max-w-sm text-[13px] text-muted-foreground">Log in with Facebook, pick your business and verify the number. About 5 minutes.</p>
        {empty}
      </div>
    );
  }
  return (
    <ul className="space-y-2">
      {numbers.map((n) => {
        const [tone, label] = health(n);
        const name = n.verified_name ?? n.waba?.name;
        return (
          <li key={n.id}>
            <Link
              href={`/app/numbers/${n.phone_number_id}`}
              className="group flex items-center gap-3 rounded-xl border bg-background p-3 pr-2 shadow-card transition-colors hover:border-foreground/20 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none sm:gap-4 sm:p-4 sm:pr-3"
            >
              <span className="flex size-10 shrink-0 items-center justify-center rounded-full border bg-brand-soft text-sm font-semibold text-brand-ink">
                {(name ?? "#").charAt(0).toUpperCase()}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate font-semibold tabular-nums">{n.display_phone_number ?? n.phone_number_id}</span>
                <span className="block truncate text-[13px] text-muted-foreground">
                  {name ?? "Name pending"} · {n.mode === "coexistence" ? "WhatsApp Business app" : "Cloud API"}
                  {n.messaging_limit && <span className="max-sm:hidden"> · {tierLabel(n.messaging_limit)}</span>}
                </span>
              </span>
              <HealthDot tone={tone}>{label}</HealthDot>
              <ChevronRight className="size-4 shrink-0 text-subtle transition-transform group-hover:translate-x-0.5" />
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

/** "1 / 2 numbers", like Periskope's phones-connected count. */
export function NumberCount({ used, limit }: { used: number; limit: number }) {
  return (
    <span className="text-[13px] text-muted-foreground tabular-nums">
      {used} / {limit} numbers
    </span>
  );
}
