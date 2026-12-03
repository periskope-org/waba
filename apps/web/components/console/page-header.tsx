import { SidebarTrigger } from "@/components/ui/sidebar";

/** Every console page starts with this: one title, one line of context, at most one primary action. */
export function PageHeader({ title, description, action, back }: { title: React.ReactNode; description?: React.ReactNode; action?: React.ReactNode; back?: React.ReactNode }) {
  return (
    <div className="mb-8 space-y-4">
      <div className="flex items-center gap-2 md:hidden">
        <SidebarTrigger className="-ml-1" />
      </div>
      {back}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
        </div>
        {action}
      </div>
    </div>
  );
}
