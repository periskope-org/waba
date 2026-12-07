"use client";

import { AskButton } from "@/components/console/ask";
import { Detail, Details } from "@/components/console/details";
import { StatusDot, templateQuality, templateStatus } from "@/components/console/status";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Sheet, SheetContent, SheetDescription, SheetFooter, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Template, TemplateComponent } from "@/lib/types";
import { ExternalLink, Phone, Reply } from "lucide-react";
import { useEffect, useState } from "react";

const CATEGORY: Record<string, string> = { MARKETING: "Marketing", UTILITY: "Utility", AUTHENTICATION: "Authentication" };
const category = (c: string) => CATEGORY[c] ?? c.charAt(0) + c.slice(1).toLowerCase();
const numbersLabel = (t: Template) =>
  t.numbers.length === 1
    ? (t.numbers[0]!.display_phone_number ?? t.numbers[0]!.phone_number_id)
    : t.numbers.length
      ? `${t.numbers.length} numbers`
      : (t.waba.name ?? t.waba.id);

export function TemplatesTable({ templates }: { templates: Template[] }) {
  const [open, setOpen] = useState<Template | null>(null);
  return (
    <>
      <div className="rounded-xl border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-4">Template</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="@max-lg:hidden">Category</TableHead>
              <TableHead className="@max-2xl:hidden">Quality</TableHead>
              <TableHead className="@max-3xl:hidden">Number</TableHead>
              <TableHead aria-hidden className="p-0"><div className="w-2" /></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {templates.map((t) => {
              const [st, stLabel] = templateStatus(t.status);
              const [q, qLabel] = templateQuality(t.quality_score);
              return (
                <TableRow
                  key={`${t.waba.id}-${t.id}`}
                  tabIndex={0}
                  className="cursor-pointer"
                  onClick={() => setOpen(t)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") setOpen(t);
                  }}
                >
                  <TableCell className="w-full max-w-0 pl-4">
                    <p className="truncate font-mono text-sm" title={t.name}>{t.name}</p>
                    <p className="text-xs text-muted-foreground">{t.language}</p>
                  </TableCell>
                  <TableCell>
                    <StatusDot tone={st}>{stLabel}</StatusDot>
                  </TableCell>
                  <TableCell className="text-muted-foreground @max-lg:hidden">{category(t.category)}</TableCell>
                  <TableCell className="@max-2xl:hidden">
                    <StatusDot tone={q}>{qLabel}</StatusDot>
                  </TableCell>
                  <TableCell
                    className="max-w-48 truncate text-muted-foreground @max-3xl:hidden"
                    title={t.numbers.map((n) => n.display_phone_number).join(", ")}
                  >
                    {numbersLabel(t)}
                  </TableCell>
                  <TableCell aria-hidden className="p-0"><div className="w-2" /></TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      <TemplateSheet template={open} onClose={() => setOpen(null)} />
    </>
  );
}

/** Opens with the list's copy at once, then swaps in a fresh read from Meta (status can change any time). */
function TemplateSheet({ template, onClose }: { template: Template | null; onClose: () => void }) {
  const [fresh, setFresh] = useState<Template | null>(null);
  useEffect(() => {
    if (!template) return;
    const ctl = new AbortController();
    fetch(`/api/console/templates/${encodeURIComponent(template.id)}`, { credentials: "same-origin", signal: ctl.signal })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { template: Template } | null) => j && setFresh(j.template))
      .catch(() => {});
    return () => {
      ctl.abort();
      setFresh(null);
    };
  }, [template]);

  const t = fresh && template && fresh.id === template.id ? fresh : template;
  const [st, stLabel] = t ? templateStatus(t.status) : ["muted" as const, ""];
  const [q, qLabel] = t ? templateQuality(t.quality_score) : ["muted" as const, ""];

  return (
    <Sheet open={!!template} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full gap-0 overflow-y-auto sm:max-w-md">
        {t && (
          <>
            <SheetHeader className="border-b">
              <SheetTitle className="pr-8 font-mono text-base break-all">{t.name}</SheetTitle>
              <SheetDescription>
                {category(t.category)} · {t.language}
              </SheetDescription>
            </SheetHeader>
            <div className="space-y-6 p-4">
              {t.rejected_reason && (
                <Alert variant="destructive">
                  <AlertTitle>Meta rejected it</AlertTitle>
                  <AlertDescription>{t.rejected_reason.replace(/_/g, " ").toLowerCase()}</AlertDescription>
                </Alert>
              )}
              <Preview components={t.components} />
              <Details className="sm:grid-cols-[minmax(0,7rem)_minmax(0,1fr)]">
                <Detail label="Status">
                  <StatusDot tone={st}>{stLabel}</StatusDot>
                </Detail>
                <Detail label="Quality">
                  <StatusDot tone={q}>{qLabel}</StatusDot>
                </Detail>
                <Detail label="Numbers">{t.numbers.length ? t.numbers.map((n) => n.display_phone_number ?? n.phone_number_id).join(", ") : "—"}</Detail>
                <Detail label="WABA">{t.waba.name ?? t.waba.id}</Detail>
                <Detail label="Template ID" mono>
                  {t.id}
                </Detail>
              </Details>
            </div>
            <SheetFooter className="border-t sm:flex-row sm:justify-end">
              {t.status === "REJECTED" || t.status === "PAUSED" ? (
                <AskButton
                  prompt={`The template ${t.name} (${t.language}, id ${t.id}) is ${t.status.toLowerCase()}. Tell me why and fix it.`}
                  variant="outline"
                  onAsk={onClose}
                >
                  Fix with the assistant
                </AskButton>
              ) : (
                <AskButton prompt={`Edit the template ${t.name} (${t.language}, id ${t.id}).`} variant="outline" onAsk={onClose}>
                  Edit with the assistant
                </AskButton>
              )}
            </SheetFooter>
          </>
        )}
      </SheetContent>
    </Sheet>
  );
}

/** A WhatsApp-like bubble: header, body, footer and buttons as Meta has them. Variables stay as {{1}}. */
function Preview({ components }: { components: TemplateComponent[] }) {
  const part = (type: string) => components.find((c) => c.type === type);
  const header = part("HEADER");
  const body = part("BODY");
  const footer = part("FOOTER");
  const buttons = part("BUTTONS")?.buttons ?? [];
  return (
    <div className="rounded-xl bg-muted/60 p-4">
      <div className="max-w-80 overflow-hidden rounded-lg rounded-tl-none bg-background shadow-xs ring-1 ring-border">
        <div className="space-y-1.5 px-3 py-2.5">
          {header &&
            (header.format && header.format !== "TEXT" ? (
              <Badge variant="secondary" className="font-normal">
                {header.format.toLowerCase()} header
              </Badge>
            ) : (
              <p className="text-sm font-semibold">{header.text}</p>
            ))}
          <p className="text-sm whitespace-pre-wrap">{body?.text ?? <span className="text-muted-foreground">No body</span>}</p>
          {footer?.text && <p className="text-xs text-muted-foreground">{footer.text}</p>}
        </div>
        {buttons.length > 0 && (
          <div className="divide-y border-t">
            {buttons.map((b, i) => (
              <p key={i} className="flex items-center justify-center gap-1.5 px-3 py-2 text-sm font-medium text-brand-ink">
                {b.type === "URL" ? (
                  <ExternalLink className="size-3.5" />
                ) : b.type === "PHONE_NUMBER" ? (
                  <Phone className="size-3.5" />
                ) : (
                  <Reply className="size-3.5" />
                )}
                {b.text ?? b.type.replace(/_/g, " ").toLowerCase()}
              </p>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
