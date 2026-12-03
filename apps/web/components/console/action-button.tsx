"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { mutate } from "@/lib/mutate";

/** A button that POSTs one console API action, toasts the result and refreshes the page. */
export function ActionButton({
  path,
  success,
  children,
  variant = "outline",
}: {
  path: string;
  success: string;
  children: React.ReactNode;
  variant?: React.ComponentProps<typeof Button>["variant"];
}) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button
      variant={variant}
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await mutate("POST", path);
          toast.success(success);
          router.refresh();
        } catch (e) {
          toast.error((e as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      {busy && <Spinner />}
      {children}
    </Button>
  );
}
