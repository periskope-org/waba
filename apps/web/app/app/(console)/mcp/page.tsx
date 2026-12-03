import { ChevronDown, Plug } from "lucide-react";
import { AppsTable } from "@/components/console/api/access-tables";
import { CopyField } from "@/components/console/copy";
import { EmptyState } from "@/components/console/empty-state";
import { SetupTabs } from "@/components/console/mcp/setup-tabs";
import { PageHeader } from "@/components/console/page-header";
import { Section } from "@/components/console/section";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { api } from "@/lib/api";
import { DOCS_URL } from "@/lib/config";
import type { ApiAccess } from "@/lib/types";

export const metadata = { title: "MCP" };

export default async function McpPage() {
  const a = await api<ApiAccess>("/api-access", { next: "/app/mcp" });
  return (
    <>
      <PageHeader title="MCP" description="Add waba.cloud to your AI app. You sign in once and approve what it can do." />
      <div className="space-y-10">
        <Section title="Server URL">
          <CopyField value={a.mcp_url} className="max-w-xl" />
          <p className="text-sm text-muted-foreground">
            Streamable HTTP with OAuth sign-in.{" "}
            <a href={DOCS_URL} target="_blank" rel="noopener" className="text-foreground underline underline-offset-4">
              Docs
            </a>
          </p>
        </Section>

        <Section title="Add it to your app">
          <SetupTabs url={a.mcp_url} />
        </Section>

        <Section title="Connected apps">
          {a.apps.length ? (
            <AppsTable apps={a.apps} canManage={a.can_manage} />
          ) : (
            <EmptyState icon={Plug} title="No apps connected" description="Apps show up here once someone adds the URL above and approves access." />
          )}
        </Section>

        {a.tools.length > 0 && (
          <Collapsible>
            <CollapsibleTrigger asChild>
              <Button variant="ghost" size="sm" className="group -ml-2 text-muted-foreground">
                All {a.tools.length} tools
                <ChevronDown className="transition-transform group-data-[state=open]:rotate-180" />
              </Button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <dl className="mt-3 divide-y rounded-xl border">
                {a.tools.map((t) => (
                  <div key={t.name} className="grid gap-1 px-4 py-3 sm:grid-cols-[14rem_1fr] sm:gap-4">
                    <dt className="font-mono text-xs">{t.name}</dt>
                    <dd className="text-sm text-muted-foreground">{t.description}</dd>
                  </div>
                ))}
              </dl>
            </CollapsibleContent>
          </Collapsible>
        )}
      </div>
    </>
  );
}
