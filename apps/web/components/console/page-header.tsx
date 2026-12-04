import { AgentToggle } from "@/components/console/agent/agent-panel";

/**
 * Every console page starts with this: one title, one line of context, at most one primary action, and
 * the agent toggle at the top right (on phones the top bar has it instead).
 */
export function PageHeader({
  title,
  description,
  action,
  back,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  back?: React.ReactNode;
}) {
  return (
    <div className="mb-7 space-y-4">
      {back}
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3 sm:flex-nowrap">
        <div className="min-w-0 flex-1 basis-64 space-y-1">
          <h1 className="font-serif text-[28px] leading-[34px] font-normal tracking-[-0.4px]">{title}</h1>
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {action}
          <AgentToggle className="max-md:hidden" />
        </div>
      </div>
    </div>
  );
}
