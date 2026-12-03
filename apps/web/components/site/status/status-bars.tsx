import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { LEVEL_CLASS, type StatusDay } from "@/lib/status";
import { cn } from "@/lib/utils";

const label = (d: StatusDay) => {
  const date = new Date(`${d.date}T00:00:00Z`).toLocaleDateString("en", { day: "numeric", month: "short", timeZone: "UTC" });
  if (d.level === "none") return [date, "No data"];
  return [date, `${((d.uptime ?? 0) * 100).toFixed(2)}% uptime${d.incidents.length ? ` · ${d.incidents.join(", ")}` : ""}`];
};

export function StatusBars({ days }: { days: StatusDay[] }) {
  return (
    <div className="flex h-8 gap-[2px]">
      {days.map((d, i) => {
        const [date, text] = label(d);
        return (
          <Tooltip key={d.date}>
            <TooltipTrigger asChild>
              <span className={cn("flex-1 rounded-[2px] transition-opacity hover:opacity-70", LEVEL_CLASS[d.level], i < days.length - 30 && "max-sm:hidden")} />
            </TooltipTrigger>
            <TooltipContent>
              <p className="font-medium">{date}</p>
              <p className="opacity-80">{text}</p>
            </TooltipContent>
          </Tooltip>
        );
      })}
    </div>
  );
}
