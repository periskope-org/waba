"use client";

import { AppLogo } from "@/components/brand/app-logos";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { AI_APPS } from "@/lib/ai-apps";
import { Check, ChevronDown, Copy } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

/**
 * A button that opens a menu: Open in ChatGPT, Claude or Grok with `prompt`, or copy it for any other app.
 * The links are the same ones the site's home page uses (lib/ai-apps).
 */
export function OpenWithAI({
  prompt,
  label = "Set up with your AI",
  variant = "outline",
  size = "default",
  className,
  id,
}: {
  prompt: string;
  label?: string;
  variant?: "outline" | "ghost" | "secondary";
  size?: "default" | "sm";
  className?: string;
  /** A stable id for the button. Radix would make one with useId, which can differ between server and browser here. */
  id?: string;
}) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(prompt);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
      toast.success("Prompt copied. Paste it into your AI app.");
    } catch {
      toast.error("Couldn't copy. Your browser blocked it.");
    }
  };
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button {...(id ? { id } : {})} variant={variant} size={size} className={className}>
          {label}
          <ChevronDown className="text-muted-foreground" aria-hidden />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        {AI_APPS.map((a) => (
          <DropdownMenuItem key={a.key} asChild>
            <a href={a.url(prompt)} target="_blank" rel="noopener noreferrer">
              <AppLogo name={a.logo} />
              Open in {a.label}
            </a>
          </DropdownMenuItem>
        ))}
        <DropdownMenuItem
          onSelect={(e) => {
            e.preventDefault();
            void copy();
          }}
        >
          {copied ? <Check /> : <Copy />}
          {copied ? "Copied" : "Copy prompt"}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
