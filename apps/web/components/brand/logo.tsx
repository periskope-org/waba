import Image from "next/image";
import Link from "next/link";
import { cn } from "@/lib/utils";

export function Mark({ className }: { className?: string }) {
  return <Image src="/brand/mark.png" alt="" width={64} height={64} className={cn("size-7 rounded-md", className)} priority />;
}

export function Logo({ href = "/", className }: { href?: string; className?: string }) {
  return (
    <Link href={href} className={cn("flex items-center gap-2 font-semibold tracking-tight", className)} aria-label="waba.cloud home">
      <Mark />
      <span>waba.cloud</span>
    </Link>
  );
}
