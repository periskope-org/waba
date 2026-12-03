"use client";

import { AskMenuItem } from "@/components/console/ask";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { BroadcastDetail } from "@/lib/types";
import { ChevronDown, Sparkles } from "lucide-react";

/**
 * Pause, resume, continue or cancel: the agent does it, so it can explain the effect and confirm first.
 * The API says which apply (admins only).
 */
export function BroadcastActions({ id, name, status, actions }: { id: string; name: string; status: string; actions: BroadcastDetail["actions"] }) {
  if (!actions.pause && !actions.resume && !actions.cancel) return null;
  const which = `the broadcast “${name}” (${id})`;
  const approving = status === "awaiting_approval";
  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant="outline">
          <Sparkles />
          Ask agent
          <ChevronDown className="text-muted-foreground" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-56">
        {actions.resume && (
          <AskMenuItem
            prompt={approving ? `The test batch for ${which} is done. Show me the results, then continue to everyone if they look fine.` : `Resume ${which}.`}
          >
            {approving ? "Continue to everyone" : "Resume"}
          </AskMenuItem>
        )}
        {actions.pause && <AskMenuItem prompt={`Pause ${which}.`}>Pause</AskMenuItem>}
        {actions.cancel && (
          <>
            <DropdownMenuSeparator />
            <AskMenuItem prompt={`Cancel ${which}. Tell me what happens to the people who haven't got it yet before you do.`} destructive>
              Cancel broadcast
            </AskMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
