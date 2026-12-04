"use client";

import { useEffect } from "react";
import { useAgent } from "@/components/console/agent/agent-panel";

const KEY = "waba:home-assistant-opened";

/** Home's right column is the assistant: open it once per visit on screens wide enough to show it beside the page. */
export function OpenAssistant() {
  const { setOpen } = useAgent();
  useEffect(() => {
    if (!window.matchMedia("(min-width: 1024px)").matches) return;
    try {
      if (sessionStorage.getItem(KEY)) return;
      sessionStorage.setItem(KEY, "1");
    } catch {}
    setOpen(true);
  }, [setOpen]);
  return null;
}
