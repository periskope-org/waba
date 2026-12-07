"use client";

import { OpenWithAI } from "@/components/ai/open-with-ai";
import { pageFor } from "@/components/console/nav";
import { taskPrompt } from "@/lib/ai-apps";
import { usePathname } from "next/navigation";

/** "Set up with your AI" at the top right of every console page: the person's own AI app, asked to help with this page. */
export function SetupWithAI({ className }: { className?: string }) {
  const page = pageFor(usePathname());
  return <OpenWithAI id="setup-with-ai" className={className} prompt={taskPrompt(page.task ?? "set up WhatsApp and run it with waba.cloud")} />;
}
