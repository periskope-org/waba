import { cn } from "@/lib/utils";

/** Pretty-printed JSON in a scrollable box. */
export function JsonBlock({ value, className }: { value: unknown; className?: string }) {
  return (
    <pre className={cn("max-h-[28rem] overflow-auto rounded-xl border bg-muted/40 p-4 font-mono text-xs leading-relaxed", className)}>
      {typeof value === "string" ? value : JSON.stringify(value, null, 2)}
    </pre>
  );
}
