import { AssistantReopen } from "@/components/console/agent/agent-panel";
import { SetupWithAI } from "@/components/console/setup-with-ai";

/**
 * Every console page starts with this: one title, one line of context, at most one primary action, then
 * "Set up with your AI" and, while the assistant is hidden, the button that shows it again (on phones the
 * top bar has the assistant instead).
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
    <div className="mb-8 space-y-4">
      {back}
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
        <div className="min-w-0 flex-1 basis-72 space-y-1">
          <h1 className="font-serif text-[28px] leading-[34px] font-normal tracking-[-0.4px]">{title}</h1>
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
        </div>
        <div className="ml-auto flex shrink-0 flex-wrap items-center justify-end gap-2">
          {action}
          <SetupWithAI />
          <AssistantReopen className="max-md:hidden" />
        </div>
      </div>
    </div>
  );
}
