"use client";

import { useEffect, useRef } from "react";
import { Button } from "@/components/ui/button";

export function AutoSubmit({ token }: { token: string }) {
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => form.current?.submit(), []);
  return (
    <form ref={form} method="post" action="/login/link">
      <input type="hidden" name="token" value={token} />
      <Button className="w-full" size="lg">
        Continue to the console
      </Button>
    </form>
  );
}
