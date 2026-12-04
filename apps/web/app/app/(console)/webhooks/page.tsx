import { Webhook } from "lucide-react";
import { AskButton } from "@/components/console/ask";
import { EmptyState } from "@/components/console/empty-state";
import { PageHeader } from "@/components/console/page-header";
import { EndpointsTable } from "@/components/console/webhooks/endpoints-table";
import { api } from "@/lib/api";
import { DOCS_URL } from "@/lib/config";
import type { Webhooks } from "@/lib/types";

export const metadata = { title: "Webhooks" };

export default async function WebhooksPage() {
  const w = await api<Webhooks>("/webhooks", { next: "/app/webhooks" });
  return (
    <>
      <PageHeader title="Webhooks" description="Get WhatsApp events delivered to your server." action={w.can_manage ? <AskButton prompt="Add a webhook endpoint. Ask me for the URL and which events it should get.">Add endpoint</AskButton> : undefined} />
      <div className="space-y-4">
        <p className="text-sm text-muted-foreground">
          Every request is signed with Standard Webhooks headers using your endpoint’s secret.{" "}
          <a href={`${DOCS_URL}/api#receiving-events`} target="_blank" rel="noopener" className="text-foreground underline underline-offset-4">
            How to verify signatures
          </a>
        </p>
        {w.endpoints.length ? (
          <EndpointsTable endpoints={w.endpoints} canManage={w.can_manage} />
        ) : (
          <EmptyState
            icon={Webhook}
            title="No endpoints yet"
            description={
              w.can_manage
                ? "Add a URL and we’ll send it every WhatsApp event: messages, delivery statuses, template reviews and more."
                : "An admin can add a webhook endpoint."
            }
            action={w.can_manage ? <AskButton prompt="Add a webhook endpoint. Ask me for the URL and which events it should get." variant="outline">Ask agent to add one</AskButton> : undefined}
          />
        )}
      </div>
    </>
  );
}
