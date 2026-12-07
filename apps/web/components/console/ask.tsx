"use client";

import { useAgent } from "@/components/console/agent/agent-panel";
import { Button } from "@/components/ui/button";
import { DropdownMenuItem } from "@/components/ui/dropdown-menu";
import { Sparkles } from "lucide-react";

/**
 * The console doesn't have forms for things an agent can do. This button hands the job to the agent
 * panel with a clear prompt instead.
 */
export function AskButton({
  prompt,
  children,
  variant = "default",
  size = "default",
  className,
  onAsk,
}: {
  prompt: string;
  /** Runs after asking, e.g. to close the dialog the button sits in. */
  onAsk?: () => void;
  children: React.ReactNode;
  variant?: "default" | "outline" | "ghost" | "secondary";
  size?: "default" | "sm";
  className?: string;
}) {
  const { ask } = useAgent();
  return (
    <Button
      variant={variant}
      size={size}
      onClick={() => {
        ask(prompt);
        onAsk?.();
      }}
      className={className}
    >
      <Sparkles />
      {children}
    </Button>
  );
}

/** A row-menu item that asks the agent. Same shape as any other DropdownMenuItem. */
export function AskMenuItem({ prompt, children, destructive }: { prompt: string; children: React.ReactNode; destructive?: boolean }) {
  const { ask } = useAgent();
  return (
    <DropdownMenuItem variant={destructive ? "destructive" : "default"} onSelect={() => ask(prompt)}>
      <Sparkles />
      {children}
    </DropdownMenuItem>
  );
}
