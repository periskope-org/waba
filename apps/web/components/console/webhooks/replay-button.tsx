"use client";

import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { mutate } from "@/lib/mutate";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

/** Sends this delivery's event to its endpoint again, as a new delivery (same as the webhook_replay MCP tool). */
export function ReplayButton({ id }: { id: string }) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  return (
    <Button
      variant="outline"
      disabled={pending}
      onClick={async () => {
        setPending(true);
        try {
          await mutate("POST", `/deliveries/${encodeURIComponent(id)}/replay`);
          toast.success("Queued again. It shows up in the delivery log as a replay.");
          router.refresh();
        } catch (e) {
          toast.error((e as Error).message);
        } finally {
          setPending(false);
        }
      }}
    >
      {pending && <Spinner />}
      Send again
    </Button>
  );
}
