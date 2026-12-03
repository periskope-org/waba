import Link from "next/link";
import { Button } from "@/components/ui/button";

/**
 * Cursor paging under a table: "Older" (or another label) for the next page, and a way back to the first page
 * once you've paged. Renders nothing when there's only one page.
 */
export function Pager({ next, first, nextLabel = "Older", firstLabel = "Newest" }: { next?: string | null; first?: string | null; nextLabel?: string; firstLabel?: string }) {
  if (!next && !first) return null;
  return (
    <div className="flex justify-end gap-2 border-t p-3">
      {first && (
        <Button variant="ghost" size="sm" asChild>
          <Link href={first}>{firstLabel}</Link>
        </Button>
      )}
      {next && (
        <Button variant="outline" size="sm" asChild>
          <Link href={next}>{nextLabel}</Link>
        </Button>
      )}
    </div>
  );
}
