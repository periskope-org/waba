import type { Metadata } from "next";
import { headers } from "next/headers";
import { AgentPanel, AgentProvider } from "@/components/console/agent/agent-panel";
import { MobileBar, Rail, SectionNav } from "@/components/console/shell";
import { api } from "@/lib/api";
import type { Me } from "@/lib/types";

export const metadata: Metadata = { title: { default: "Console", template: "%s · waba.cloud" }, robots: { index: false } };

/** [rail][section column, if the section has pages][page][agent panel]. On phones: a top bar with a menu sheet. */
export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  const me = await api<Me>("/me", { next: (await headers()).get("x-pathname") ?? "/app" });
  return (
    <AgentProvider>
      <div className="flex min-h-svh bg-background">
        <Rail me={me} />
        <SectionNav />
        <div className="flex min-w-0 flex-1 flex-col">
          <MobileBar me={me} />
          <main className="mx-auto w-full max-w-5xl px-4 py-6 sm:px-8 md:py-10">{children}</main>
        </div>
        <AgentPanel />
      </div>
    </AgentProvider>
  );
}
