"use client";

import { Check, Circle, Clock, Minus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import type { Home } from "@/lib/types";

const WHO = { agent: "Your agent", human: "You", meta: "Meta" } as const;

export function SetupCard({ setup }: { setup: Home["setup"] }) {
  const [done, total] = setup.progress.split("/").map(Number) as [number, number];
  return (
    <div className="space-y-4 rounded-xl border p-5">
      <div className="flex items-start justify-between gap-4">
        <div className="space-y-1">
          <p className="font-medium">Finish setup</p>
          <p className="text-sm text-muted-foreground">{setup.next ? `Next: ${setup.next.title}. ${WHO[setup.next.who as keyof typeof WHO] ?? ""} does this.` : setup.note}</p>
        </div>
        <span className="shrink-0 font-mono text-sm text-muted-foreground">
          {done}/{total}
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-muted">
        <div className="h-full rounded-full bg-brand transition-all" style={{ width: `${Math.round((done / Math.max(1, total)) * 100)}%` }} />
      </div>
      <Sheet>
        <SheetTrigger asChild>
          <Button variant="link" size="sm" className="h-auto p-0 text-muted-foreground">
            See all steps
          </Button>
        </SheetTrigger>
        <SheetContent className="overflow-y-auto sm:max-w-md">
          <SheetHeader>
            <SheetTitle>Setup</SheetTitle>
            <SheetDescription>Your agent does most of this. Steps marked “You” need you.</SheetDescription>
          </SheetHeader>
          <ol className="space-y-1 px-4 pb-6">
            {setup.steps.map((s) => (
              <li key={s.id} className="flex gap-3 rounded-lg p-3 hover:bg-muted/50">
                <StepIcon status={s.status} />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <p className={s.status === "done" || s.status === "not_needed" ? "text-sm text-muted-foreground line-through" : "text-sm font-medium"}>{s.title}</p>
                    <Badge variant="outline" className="shrink-0">
                      {WHO[s.who]}
                    </Badge>
                  </div>
                  {s.status !== "done" && <p className="text-xs text-muted-foreground">{s.how ?? s.why}</p>}
                </div>
              </li>
            ))}
          </ol>
        </SheetContent>
      </Sheet>
    </div>
  );
}

function StepIcon({ status }: { status: string }) {
  if (status === "done") return <Check className="mt-0.5 size-4 shrink-0 text-brand" />;
  if (status === "waiting") return <Clock className="mt-0.5 size-4 shrink-0 text-warning" />;
  if (status === "skipped" || status === "not_needed") return <Minus className="mt-0.5 size-4 shrink-0 text-muted-foreground" />;
  return <Circle className="mt-0.5 size-4 shrink-0 text-muted-foreground" />;
}
