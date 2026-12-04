import Link from "next/link";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { PageHeader } from "./page-header";

const TABS = [
  { key: "messages", label: "Messages", href: "/app/logs" },
  { key: "webhooks", label: "Webhook deliveries", href: "/app/logs/webhooks" },
  { key: "activity", label: "Activity", href: "/app/logs/activity" },
  { key: "requests", label: "API requests", href: "/app/logs/requests" },
] as const;

export type LogsTab = (typeof TABS)[number]["key"];

/** The Logs title and its tabs. Each tab is its own route so filtered views stay shareable. */
export function LogsHeader({ active }: { active: LogsTab }) {
  return (
    <>
      <PageHeader title="Logs" description="Everything your agents and WhatsApp did, newest first." />
      <Tabs value={active} className="-mt-4 mb-6">
        <TabsList variant="line" className="max-w-full justify-start overflow-x-auto">
          {TABS.map((t) => (
            <TabsTrigger key={t.key} value={t.key} asChild className="flex-none">
              <Link href={t.href}>{t.label}</Link>
            </TabsTrigger>
          ))}
        </TabsList>
      </Tabs>
    </>
  );
}
