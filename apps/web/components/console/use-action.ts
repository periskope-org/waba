"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";

/**
 * Runs a console API change, then refreshes the server-rendered page.
 * `error` holds the server's message so the form that caused it can show it next to its controls.
 */
export function useAction() {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(
    async <T>(fn: () => Promise<T>): Promise<{ ok: true; data: T } | { ok: false; error: string }> => {
      setPending(true);
      setError(null);
      try {
        const data = await fn();
        router.refresh();
        return { ok: true, data };
      } catch (e) {
        const msg = (e as Error).message;
        setError(msg);
        return { ok: false, error: msg };
      } finally {
        setPending(false);
      }
    },
    [router],
  );

  return { run, pending, error, clearError: () => setError(null) };
}
