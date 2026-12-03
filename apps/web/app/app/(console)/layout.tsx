import type { Metadata } from "next";
import { headers } from "next/headers";
import { AppSidebar } from "@/components/console/app-sidebar";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { api } from "@/lib/api";
import type { Me } from "@/lib/types";

export const metadata: Metadata = { title: { default: "Console", template: "%s · waba.cloud" }, robots: { index: false } };

export default async function ConsoleLayout({ children }: { children: React.ReactNode }) {
  const me = await api<Me>("/me", { next: (await headers()).get("x-pathname") ?? "/app" });
  return (
    <SidebarProvider>
      <AppSidebar me={me} />
      <SidebarInset>
        <div className="mx-auto w-full max-w-5xl px-4 py-8 sm:px-8 md:py-10">{children}</div>
      </SidebarInset>
    </SidebarProvider>
  );
}
