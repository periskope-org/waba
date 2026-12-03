import { ChevronDown, KeyRound, Plug } from "lucide-react";
import { AppsTable, KeysTable } from "@/components/console/api/access-tables";
import { CreateKey } from "@/components/console/api/create-key";
import { CopyField } from "@/components/console/copy";
import { EmptyState } from "@/components/console/empty-state";
import { PageHeader } from "@/components/console/page-header";
import { Section } from "@/components/console/section";
import { Button } from "@/components/ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { api } from "@/lib/api";
import { DOCS_URL } from "@/lib/config";
import type { ApiAccess } from "@/lib/types";

export const metadata = { title: "API" };

export default async function ApiPage() {
  const a = await api<ApiAccess>("/api-access", { next: "/app/api" });
  return (
    <>
      <PageHeader title="API" description="Connect AI apps over MCP, or call the API with a key." action={a.can_manage ? <CreateKey scopes={a.all_scopes} mcpUrl={a.mcp_url} /> : undefined} />
      <div className="space-y-10">
        <Section title="MCP server">
          <CopyField value={a.mcp_url} className="max-w-xl" />
          <p className="text-sm text-muted-foreground">
            Add this URL as a custom connector in Claude, ChatGPT or any MCP client. You’ll sign in once and approve access.{" "}
            <a href={DOCS_URL} target="_blank" rel="noopener" className="text-foreground underline underline-offset-4">
              Docs
            </a>
          </p>
        </Section>

        <Section title="API keys">
          {a.keys.length ? (
            <KeysTable keys={a.keys} canManage={a.can_manage} />
          ) : (
            <EmptyState icon={KeyRound} title="No API keys" description="Create one for a server or script that calls waba.cloud without an AI app." />
          )}
        </Section>

        <Section title="Connected apps">
          {a.apps.length ? (
            <AppsTable apps={a.apps} canManage={a.can_manage} />
          ) : (
            <EmptyState icon={Plug} title="No apps connected" description="Add the MCP URL above in Claude, ChatGPT or another AI app." />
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
