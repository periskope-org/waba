import { KeyRound } from "lucide-react";
import Link from "next/link";
import { KeysTable } from "@/components/console/api/access-tables";
import { CreateKey } from "@/components/console/api/create-key";
import { CopyField } from "@/components/console/copy";
import { EmptyState } from "@/components/console/empty-state";
import { PageHeader } from "@/components/console/page-header";
import { Section } from "@/components/console/section";
import { api } from "@/lib/api";
import { DOCS_URL } from "@/lib/config";
import type { ApiAccess } from "@/lib/types";

export const metadata = { title: "API" };

export default async function ApiPage() {
  const a = await api<ApiAccess>("/api-access", { next: "/app/api" });
  return (
    <>
      <PageHeader title="API" description="Keys for servers and scripts that call waba.cloud without an AI app." action={a.can_manage ? <CreateKey scopes={a.all_scopes} mcpUrl={a.mcp_url} /> : undefined} />
      <div className="space-y-10">
        <Section title="Endpoint">
          <CopyField value={a.mcp_url.replace(/\/mcp$/, "/v1/<tool>")} className="max-w-xl" />
          <p className="text-sm text-muted-foreground">
            POST each tool&apos;s arguments as JSON. Send the key as <code className="font-mono text-xs">Authorization: Bearer &lt;key&gt;</code>. AI apps sign in instead: see{" "}
            <Link href="/app/mcp" className="text-foreground underline underline-offset-4">
              MCP
            </Link>
            .{" "}
            <a href={`${DOCS_URL}/api`} target="_blank" rel="noopener" className="text-foreground underline underline-offset-4">
              API docs
            </a>
          </p>
        </Section>

        <Section title="API keys">
          {a.keys.length ? (
            <KeysTable keys={a.keys} canManage={a.can_manage} />
          ) : (
            <EmptyState
              icon={KeyRound}
              title="No API keys"
              description={a.can_manage ? "Create one for a server or script. You see the key once, when it’s created." : "An admin can create a key."}
            />
          )}
        </Section>
      </div>
    </>
  );
}
