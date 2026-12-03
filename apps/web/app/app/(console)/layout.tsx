import { AgentPanel, AgentProvider } from "@/components/console/agent/agent-panel";
import { MobileBar, Sidebar } from "@/components/console/shell";
import { api } from "@/lib/api";
import type { Me } from "@/lib/types";
import type { Metadata } from "next";
import { headers } from "next/headers";

export const metadata: Metadata = { title: { default: "Console", template: "%s · waba.cloud" }, robots: { index: false } };

/** [sidebar on the gray backdrop][page, a white rounded panel][agent panel, another panel]. On phones: a top bar with a menu sheet. */
export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  const me = await api<Me>("/me", { next: (await headers()).get("x-pathname") ?? "/app" });
  return (
    <AgentProvider>
      <div className="flex min-h-svh bg-background md:bg-sidebar">
        <Sidebar me={me} />
        {/* The page sits on the gray backdrop as a white panel with rounded corners. */}
        <div className="flex min-w-0 flex-1 flex-col md:py-2 md:pr-2">
          <MobileBar me={me} />
          <div className="flex-1 md:rounded-xl md:border md:bg-background md:shadow-sm">
            <main className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-8 md:py-10">{children}</main>
          </div>
        </div>
        <AgentPanel />
      </div>
    </AgentProvider>
  );
}
