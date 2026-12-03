"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** An icon button that copies `value` and shows a check for a moment. */
export function CopyButton({ value, label = "Copy", className }: { value: string; label?: string; className?: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    await navigator.clipboard.writeText(value).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };
  return (
    <Button type="button" variant="ghost" size="icon-sm" onClick={copy} aria-label={copied ? "Copied" : label} className={className}>
      {copied ? <Check className="text-brand" /> : <Copy />}
    </Button>
  );
}

/** A read-only value in monospace with a copy button: URLs, keys, secrets. */
export function CopyField({ value, className }: { value: string; className?: string }) {
  return (
    <div className={cn("flex min-w-0 items-center gap-2 rounded-lg border bg-muted/40 py-1 pr-1 pl-3", className)}>
      <code className="min-w-0 flex-1 truncate font-mono text-sm" title={value}>
        {value}
      </code>
      <CopyButton value={value} />
    </div>
  );
}
