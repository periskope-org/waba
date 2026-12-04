"use client";

import { SearchIcon } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useState } from "react";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export type FilterField =
  | { kind: "select"; name: string; label: string; all: string; options: readonly (readonly [value: string, label: string])[] }
  | {
      kind: "input";
      name: string;
      label: string;
      placeholder: string;
      inputMode?: React.HTMLAttributes<HTMLInputElement>["inputMode"];
      /** A page's main search: wider, with a magnifier, full width on phones. */
      search?: boolean;
    };

const ALL = "__all";

/**
 * One compact row of filters that live in the URL, so a filtered view can be shared.
 * Changing a filter drops the page cursor and starts from the newest.
 */
export function FilterBar({ fields, values }: { fields: FilterField[]; values: Record<string, string | undefined> }) {
  const router = useRouter();
  const path = usePathname();

  const go = (name: string, value: string) => {
    const next = new URLSearchParams();
    for (const f of fields) {
      const v = f.name === name ? value : values[f.name];
      if (v) next.set(f.name, v);
    }
    const q = next.toString();
    router.push(q ? `${path}?${q}` : path);
  };

  return (
    <div className="flex flex-wrap items-center gap-2">
      {fields.map((f) =>
        f.kind === "select" ? (
          <Select key={f.name} value={values[f.name] || ALL} onValueChange={(v) => go(f.name, v === ALL ? "" : v)}>
            <SelectTrigger aria-label={f.label} className="min-w-36">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>{f.all}</SelectItem>
              {f.options.map(([v, l]) => (
                <SelectItem key={v} value={v}>
                  {l}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        ) : (
          <TextFilter key={`${f.name}:${values[f.name] ?? ""}`} field={f} initial={values[f.name] ?? ""} onCommit={(v) => go(f.name, v.trim())} />
        ),
      )}
    </div>
  );
}

function TextFilter({ field, initial, onCommit }: { field: Extract<FilterField, { kind: "input" }>; initial: string; onCommit: (v: string) => void }) {
  const [v, setV] = useState(initial);
  return (
    <form
      className={field.search ? "relative max-sm:w-full" : undefined}
      onSubmit={(e) => {
        e.preventDefault();
        onCommit(v);
      }}
    >
      {field.search && <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-subtle" aria-hidden />}
      <Input
        aria-label={field.label}
        placeholder={field.placeholder}
        inputMode={field.inputMode}
        value={v}
        onChange={(e) => setV(e.target.value)}
        onBlur={() => v !== initial && onCommit(v)}
        className={field.search ? "w-72 pl-8 max-sm:w-full" : "w-44"}
      />
    </form>
  );
}
