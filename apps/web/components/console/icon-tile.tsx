import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

export type TileTone = "brand" | "ok" | "warn" | "bad" | "info" | "muted";

const TONE: Record<TileTone, string> = {
  brand: "bg-brand-soft text-brand-ink",
  ok: "bg-success-subtle text-success-foreground",
  warn: "bg-warning-subtle text-warning-foreground",
  bad: "bg-danger-subtle text-danger-foreground",
  info: "bg-info-subtle text-info-foreground",
  muted: "bg-muted text-secondary-foreground",
};

/** A tinted rounded square holding an icon (Perisclaw's IconTile). */
export function IconTile({ icon: Icon, tone = "muted", className }: { icon: LucideIcon; tone?: TileTone; className?: string }) {
  return (
    <span className={cn("flex size-9 shrink-0 items-center justify-center rounded-[10px]", TONE[tone], className)}>
      <Icon className="size-[18px]" strokeWidth={1.75} />
    </span>
  );
}
