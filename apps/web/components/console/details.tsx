import { cn } from "@/lib/utils";

/** A short label/value list: IDs, timestamps, settings. */
export function Details({ children, className }: { children: React.ReactNode; className?: string }) {
  return <dl className={cn("grid grid-cols-1 gap-x-6 gap-y-3 text-sm sm:grid-cols-[minmax(0,12rem)_minmax(0,1fr)]", className)}>{children}</dl>;
}

export function Detail({ label, children, mono }: { label: React.ReactNode; children: React.ReactNode; mono?: boolean }) {
  return (
    <>
      <dt className="text-muted-foreground">{label}</dt>
      <dd className={cn("min-w-0 break-words max-sm:-mt-2", mono && "font-mono text-xs leading-5")}>{children}</dd>
    </>
  );
}
