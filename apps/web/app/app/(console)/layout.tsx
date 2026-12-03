import type { Metadata } from "next";
import { headers } from "next/headers";
import { AppSidebar } from "@/components/console/app-sidebar";
import { AgentPanel, AgentProvider, AgentToggle } from "@/components/console/agent/agent-panel";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { api } from "@/lib/api";
import type { Me } from "@/lib/types";

export const metadata: Metadata = { title: { default: "Console", template: "%s · waba.cloud" }, robots: { index: false } };

export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  const me = await api<Me>("/me", { next: (await headers()).get("x-pathname") ?? "/app" });
  return (
    <AgentProvider>
      <SidebarProvider>
        <AppSidebar me={me} />
        <SidebarInset className="min-w-0">
          {/* Temporary: the console shell will place the toggle in its header. */}
          <div className="flex justify-end px-4 pt-3 sm:px-6">
            <AgentToggle />
          </div>
          <div className="mx-auto w-full max-w-5xl px-4 pt-2 pb-8 sm:px-8 md:pb-10">{children}</div>
        </SidebarInset>
        <AgentPanel />
      </SidebarProvider>
    </AgentProvider>
  );
}
