import { dateTime, shortAgo } from "@/lib/format";

/** A time in a table cell: compact ("5h ago", "yesterday"), with the full date and time on hover. */
export function When({ at, fallback = "—" }: { at: string | null | undefined; fallback?: string }) {
  if (!at) return <>{fallback}</>;
  return (
    <time dateTime={at} title={dateTime(at)}>
      {shortAgo(at)}
    </time>
  );
}
