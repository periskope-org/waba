import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

/** "used of limit" with a bar that turns amber past 70% and red past 90%. */
export function Meter({ label, used, limit, right }: { label: React.ReactNode; used: number; limit: number; right?: React.ReactNode }) {
  const pct = Math.min(100, Math.round((used / Math.max(1, limit)) * 100));
  return (
    <div className="space-y-2">
      <div className="flex items-baseline justify-between gap-4 text-sm">
        <span className="text-muted-foreground">{label}</span>
        <span className="tabular-nums">{right}</span>
      </div>
      <Progress
        value={pct}
        aria-label={typeof label === "string" ? label : undefined}
        className={cn("h-1.5", pct > 90 ? "[&>[data-slot=progress-indicator]]:bg-destructive" : pct > 70 ? "[&>[data-slot=progress-indicator]]:bg-warning" : "")}
      />
    </div>
  );
}
