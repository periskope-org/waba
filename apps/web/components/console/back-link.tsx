import { ChevronLeft } from "lucide-react";
import Link from "next/link";

/** The "back to the list" link above a detail page's title. Pass it to PageHeader's `back`. */
export function BackLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <Link href={href} className="-ml-1 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
      <ChevronLeft className="size-4" />
      {children}
    </Link>
  );
}
