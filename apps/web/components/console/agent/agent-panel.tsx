"use client";

/**
 * The console assistant: a panel on the right that manages the workspace through the same tools agents
 * use over MCP. Reads run on their own and show as a muted line; every change waits for Approve.
 *
 *   <AgentProvider>…<AgentPanel /></AgentProvider>   mount once, beside the page
 *   <AgentToggle />                                  opens and closes it
 *   useAgent().ask("Invite a teammate")              opens it and sends a prompt
 */
import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowRightIcon, ArrowUpIcon, CheckIcon, ExternalLinkIcon, HistoryIcon, Loader2Icon, PlusIcon, SparklesIcon, SquareIcon, XIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { Markdown } from "./markdown";
import { AgentError, createThread, getThread, listThreads, streamTurn, type AgentEvent, type AgentItem, type ThreadInfo } from "./agent-client";

// ───────────────────────────── State ─────────────────────────────

type Availability = "unknown" | "ready" | "unavailable";

interface AgentState {
  open: boolean;
  setOpen: (open: boolean) => void;
  ask: (prompt: string) => void;
}
interface PanelState {
  availability: Availability;
  unavailableMessage: string;
  thread: ThreadInfo | null;
  items: AgentItem[];
  busy: boolean;
  recent: (ThreadInfo & { updated_at: string })[];
  send: (text: string) => Promise<void>;
  decide: (id: string, approve: boolean) => Promise<void>;
  stop: () => void;
  newChat: () => void;
  openThread: (id: string) => Promise<void>;
  loadRecent: () => Promise<void>;
}

const AgentContext = React.createContext<(AgentState & { panel: PanelState }) | null>(null);

const UNCONFIGURED = "The assistant isn't configured on this server.";
const STORE = "waba.agent";

function remember(v: { thread?: string | null }) {
  try {
    const cur = JSON.parse(localStorage.getItem(STORE) ?? "{}");
    localStorage.setItem(STORE, JSON.stringify({ ...cur, ...v }));
  } catch {}
}
function recall(): { thread?: string | null } {
  try {
    return JSON.parse(localStorage.getItem(STORE) ?? "{}");
  } catch {
    return {};
  }
}

/** Apply one streamed event to the transcript. */
function apply(items: AgentItem[], e: AgentEvent): AgentItem[] {
  switch (e.type) {
    case "text": {
      const last = items.at(-1);
      if (last?.kind === "assistant") return [...items.slice(0, -1), { ...last, text: last.text + e.text }];
      return [...items, { kind: "assistant", text: e.text }];
    }
    case "tool":
      return [...items, { kind: "tool", id: e.id, name: e.name, label: e.label, ok: e.ok, ...(e.link ? { link: e.link } : {}) }];
    case "pending_action":
      if (items.some((i) => i.kind === "action" && i.id === e.id)) return items.map((i) => (i.kind === "action" && i.id === e.id ? { ...i, status: "pending" } : i));
      return [...items, { kind: "action", id: e.id, name: e.name, input: e.input, summary: e.summary, status: "pending" }];
    case "action_result":
      return items.map((i) => (i.kind === "action" && i.id === e.id ? { ...i, status: e.status, error: e.error } : i));
    case "error":
      return [...items, { kind: "notice", text: e.message }];
    default:
      return items;
  }
}

export function AgentProvider({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const [open, setOpenState] = React.useState(false);
  const [availability, setAvailability] = React.useState<Availability>("unknown");
  const [unavailableMessage, setUnavailableMessage] = React.useState(UNCONFIGURED);
  const [thread, setThread] = React.useState<ThreadInfo | null>(null);
  const [items, setItems] = React.useState<AgentItem[]>([]);
  const [busy, setBusy] = React.useState(false);
  const [recent, setRecent] = React.useState<PanelState["recent"]>([]);
  const abort = React.useRef<AbortController | null>(null);
  const threadRef = React.useRef<ThreadInfo | null>(null);
  const itemsRef = React.useRef<AgentItem[]>([]);
  React.useLayoutEffect(() => {
    threadRef.current = thread;
    itemsRef.current = items;
  }, [thread, items]);

  const setOpen = React.useCallback((v: boolean) => setOpenState(v), []);

  const fail = React.useCallback((e: unknown) => {
    if (e instanceof AgentError && e.code === "agent_unavailable") {
      setAvailability("unavailable");
      setUnavailableMessage(e.message || UNCONFIGURED);
      return;
    }
    if ((e as Error)?.name === "AbortError") return;
    setItems((xs) => [...xs, { kind: "notice", text: (e as Error)?.message ?? "Something went wrong. Try again." }]);
  }, []);

  const loadRecent = React.useCallback(async () => {
    try {
      const r = await listThreads();
      setRecent(r.threads);
      setAvailability("ready");
    } catch (e) {
      fail(e);
    }
  }, [fail]);

  // First open: check the assistant is available and bring back the last conversation.
  const started = React.useRef(false);
  React.useEffect(() => {
    if (!open || started.current) return;
    started.current = true;
    void (async () => {
      await loadRecent();
      const id = recall().thread;
      if (id && !threadRef.current) {
        try {
          const v = await getThread(id);
          setThread(v.thread);
          setItems(v.items);
        } catch {
          remember({ thread: null });
        }
      }
    })();
  }, [open, loadRecent]);

  const run = React.useCallback(
    async (path: (id: string) => string, body: unknown, threadId: string) => {
      const ctrl = new AbortController();
      abort.current = ctrl;
      setBusy(true);
      let changed = false;
      try {
        await streamTurn(
          path(threadId),
          body,
          (e) => {
            if (e.type === "thread") setThread((t) => (t && t.id === e.id ? { ...t, title: e.title } : t));
            if (e.type === "done") changed = e.changed;
            setItems((xs) => apply(xs, e));
          },
          ctrl.signal,
        );
      } catch (e) {
        fail(e);
      } finally {
        setBusy(false);
        abort.current = null;
        if (changed) router.refresh();
      }
    },
    [fail, router],
  );

  const ensureThread = React.useCallback(async (fresh: boolean) => {
    if (!fresh && threadRef.current) return threadRef.current;
    const v = await createThread();
    setThread(v.thread);
    setItems([]);
    remember({ thread: v.thread.id });
    setAvailability("ready");
    return v.thread;
  }, []);

  const send = React.useCallback(
    async (text: string, fresh = false) => {
      const t = text.trim();
      if (!t || abort.current) return;
      try {
        const th = await ensureThread(fresh || !!threadRef.current?.full);
        setItems((xs) => [...xs, { kind: "user", text: t }]);
        await run((id) => `/threads/${encodeURIComponent(id)}/messages`, { text: t }, th.id);
      } catch (e) {
        fail(e);
      }
    },
    [ensureThread, run, fail],
  );

  const decide = React.useCallback(
    async (id: string, approve: boolean) => {
      const th = threadRef.current;
      if (!th || abort.current) return;
      setItems((xs) => xs.map((i) => (i.kind === "action" && i.id === id ? { ...i, status: approve ? "running" : "declined" } : i)));
      await run((tid) => `/threads/${encodeURIComponent(tid)}/${approve ? "approve" : "reject"}`, { action_id: id }, th.id);
    },
    [run],
  );

  const newChat = React.useCallback(() => {
    abort.current?.abort();
    setThread(null);
    setItems([]);
    remember({ thread: null });
  }, []);

  const openThread = React.useCallback(
    async (id: string) => {
      abort.current?.abort();
      try {
        const v = await getThread(id);
        setThread(v.thread);
        setItems(v.items);
        remember({ thread: id });
      } catch (e) {
        fail(e);
      }
    },
    [fail],
  );

  const ask = React.useCallback(
    (prompt: string) => {
      setOpen(true);
      started.current = true;
      // A new conversation, unless the current one hasn't started yet.
      void send(prompt, itemsRef.current.length > 0);
    },
    [setOpen, send],
  );

  const panel: PanelState = {
    availability,
    unavailableMessage,
    thread,
    items,
    busy,
    recent,
    send: (t) => send(t),
    decide,
    stop: () => abort.current?.abort(),
    newChat,
    openThread,
    loadRecent,
  };
  return <AgentContext.Provider value={{ open, setOpen, ask, panel }}>{children}</AgentContext.Provider>;
}

function useAgentContext() {
  const c = React.useContext(AgentContext);
  if (!c) throw new Error("useAgent needs an <AgentProvider>.");
  return c;
}

/** Open, close or prompt the assistant from anywhere in the console. */
export function useAgent(): { open: boolean; setOpen: (open: boolean) => void; ask: (prompt: string) => void } {
  const { open, setOpen, ask } = useAgentContext();
  return { open, setOpen, ask };
}

// ───────────────────────────── Toggle ─────────────────────────────

export function AgentToggle({ className }: { className?: string }) {
  const { open, setOpen } = useAgent();
  return (
    <Button variant={open ? "secondary" : "ghost"} size="sm" className={className} onClick={() => setOpen(!open)} aria-pressed={open} aria-label={open ? "Close the assistant" : "Open the assistant"}>
      <SparklesIcon />
      Assistant
    </Button>
  );
}

// ───────────────────────────── Panel ─────────────────────────────

function useWide() {
  const [wide, setWide] = React.useState<boolean | null>(null);
  React.useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const on = () => setWide(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return wide;
}

/** The panel: a 380px column on wide screens, a sheet on narrow ones. */
export function AgentPanel() {
  const { open, setOpen } = useAgentContext();
  const wide = useWide();
  if (wide === null) return null;
  if (wide) {
    if (!open) return null;
    return (
      <aside aria-label="Assistant" className="sticky top-0 hidden h-svh w-[380px] shrink-0 py-2 pr-2 lg:block">
        <div className="flex h-full flex-col overflow-hidden rounded-xl bg-background">
          <PanelBody onClose={() => setOpen(false)} />
        </div>
      </aside>
    );
  }
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent side="right" showCloseButton={false} className="w-full gap-0 p-0 sm:max-w-[420px]">
        <SheetTitle className="sr-only">Assistant</SheetTitle>
        <SheetDescription className="sr-only">Manage this workspace by chatting. Changes wait for your approval.</SheetDescription>
        <PanelBody onClose={() => setOpen(false)} />
      </SheetContent>
    </Sheet>
  );
}

const SUGGESTIONS = ["Invite a teammate", "Create a template", "How are my numbers doing?"];

function PanelBody({ onClose }: { onClose: () => void }) {
  const { panel } = useAgentContext();
  const { availability, unavailableMessage, thread, items, busy, recent } = panel;
  const scroller = React.useRef<HTMLDivElement>(null);
  const pinned = React.useRef(true);

  // Follow the conversation while the reader is at the bottom.
  React.useLayoutEffect(() => {
    const el = scroller.current;
    if (el && pinned.current) el.scrollTop = el.scrollHeight;
  }, [items, busy]);

  const waiting = items.some((i) => i.kind === "action" && i.status === "pending");
  const last = items.at(-1);
  const thinking = busy && last?.kind !== "assistant";

  return (
    <div className="flex h-full min-h-0 flex-col text-sm">
      <header className="flex h-12 shrink-0 items-center gap-1 border-b px-3">
        <SparklesIcon className="size-4 text-muted-foreground" aria-hidden />
        <h2 className="mr-auto truncate font-medium" title={thread?.title || undefined}>
          Assistant
        </h2>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button variant="ghost" size="icon-sm" onClick={panel.newChat} disabled={availability === "unavailable"} aria-label="New chat">
              <PlusIcon />
            </Button>
          </TooltipTrigger>
          <TooltipContent>New chat</TooltipContent>
        </Tooltip>
        <DropdownMenu modal={false} onOpenChange={(o) => o && void panel.loadRecent()}>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" disabled={availability === "unavailable"} aria-label="Recent chats">
                  <HistoryIcon />
                </Button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent>Recent chats</TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="end" className="w-64">
            <DropdownMenuLabel>Recent chats</DropdownMenuLabel>
            {recent.length === 0 && <p className="px-2 py-1.5 text-muted-foreground">Nothing yet.</p>}
            {recent.slice(0, 12).map((t) => (
              <DropdownMenuItem key={t.id} onSelect={() => void panel.openThread(t.id)} className={cn(t.id === thread?.id && "bg-accent")}>
                <span className="truncate">{t.title}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Close the assistant">
          <XIcon />
        </Button>
      </header>

      {availability === "unavailable" ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 px-8 text-center">
          <SparklesIcon className="size-5 text-muted-foreground" aria-hidden />
          <p className="font-medium">{unavailableMessage}</p>
          <p className="text-muted-foreground">You can still use your own AI app with waba.cloud over MCP.</p>
        </div>
      ) : (
        <>
          <div
            ref={scroller}
            onScroll={(e) => {
              const el = e.currentTarget;
              pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40;
            }}
            className="min-h-0 flex-1 overflow-y-auto px-4 py-4"
            aria-live="polite"
          >
            {items.length === 0 ? (
              <Empty onPick={(s) => void panel.send(s)} disabled={availability !== "ready" || busy} />
            ) : (
              <div className="flex flex-col gap-3">
                {items.map((item, i) => (
                  <Item key={i} item={item} onDecide={panel.decide} busy={busy} />
                ))}
                {thinking && (
                  <p className="flex items-center gap-2 text-muted-foreground">
                    <Loader2Icon className="size-3.5 animate-spin" aria-hidden />
                    Working…
                  </p>
                )}
              </div>
            )}
          </div>
          <Composer busy={busy} disabled={availability !== "ready" || !!thread?.full} waiting={waiting} full={!!thread?.full} onSend={panel.send} onStop={panel.stop} />
        </>
      )}
    </div>
  );
}

function Empty({ onPick, disabled }: { onPick: (s: string) => void; disabled: boolean }) {
  return (
    <div className="flex h-full flex-col justify-end gap-4">
      <div className="space-y-1">
        <p className="font-medium">What do you want to do?</p>
        <p className="text-muted-foreground">I can manage your team, numbers, templates, broadcasts and webhooks. Changes wait for your approval.</p>
      </div>
      <div className="flex flex-wrap gap-2">
        {SUGGESTIONS.map((s) => (
          <Button key={s} variant="outline" size="sm" className="rounded-full" disabled={disabled} onClick={() => onPick(s)}>
            {s}
          </Button>
        ))}
      </div>
    </div>
  );
}

function Item({ item, onDecide, busy }: { item: AgentItem; onDecide: (id: string, approve: boolean) => void; busy: boolean }) {
  switch (item.kind) {
    case "user":
      return <div className="ml-8 self-end rounded-2xl rounded-br-md bg-muted px-3 py-2 whitespace-pre-wrap">{item.text}</div>;
    case "assistant":
      return (
        <div className="break-words">
          <Markdown text={item.text} />
        </div>
      );
    case "tool":
      return (
        <div className="space-y-2">
          <p className={cn("flex items-center gap-1.5 text-xs text-muted-foreground", !item.ok && "text-destructive/80")}>
            {item.ok ? <CheckIcon className="size-3" aria-hidden /> : <XIcon className="size-3" aria-hidden />}
            {item.ok ? item.label : `${item.label} (didn't work)`}
          </p>
          {item.link && (
            <a
              href={item.link.url}
              target="_blank"
              rel="noopener noreferrer"
              className="flex items-center justify-between gap-3 rounded-xl border bg-background px-3.5 py-3 shadow-card transition-shadow hover:shadow-floating"
            >
              <span className="flex items-center gap-2.5">
                <span className="flex size-8 items-center justify-center rounded-lg bg-brand-soft text-brand-ink">
                  <ExternalLinkIcon className="size-4" aria-hidden />
                </span>
                <span>
                  <span className="block font-medium">{item.link.label}</span>
                  <span className="block text-xs text-muted-foreground">Opens Meta&rsquo;s signup in a new tab. Link works for 24 hours.</span>
                </span>
              </span>
              <ArrowRightIcon className="size-4 text-muted-foreground" aria-hidden />
            </a>
          )}
        </div>
      );
    case "notice":
      return <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-destructive">{item.text}</p>;
    case "action":
      return <ActionCard item={item} onDecide={onDecide} busy={busy} />;
  }
}

function ActionCard({ item, onDecide, busy }: { item: Extract<AgentItem, { kind: "action" }>; onDecide: (id: string, approve: boolean) => void; busy: boolean }) {
  const status = {
    pending: null,
    running: (
      <span className="flex items-center gap-1.5 text-muted-foreground">
        <Loader2Icon className="size-3.5 animate-spin" aria-hidden /> Running…
      </span>
    ),
    done: (
      <span className="flex items-center gap-1.5 text-muted-foreground">
        <CheckIcon className="size-3.5" aria-hidden /> Done
      </span>
    ),
    declined: <span className="text-muted-foreground">Cancelled</span>,
    failed: <span className="text-destructive">{item.error ? `Didn't work: ${item.error}` : "Didn't work"}</span>,
  }[item.status];
  return (
    <div className={cn("rounded-xl border px-3 py-2.5", item.status === "pending" ? "border-foreground/20 bg-background shadow-xs" : "bg-muted/40")}>
      <p className={cn("font-medium", item.status === "declined" && "text-muted-foreground line-through decoration-muted-foreground/40")}>{item.summary}</p>
      {item.status === "pending" ? (
        <div className="mt-2.5 flex gap-2">
          <Button size="sm" onClick={() => onDecide(item.id, true)} disabled={busy}>
            Approve
          </Button>
          <Button size="sm" variant="ghost" onClick={() => onDecide(item.id, false)} disabled={busy}>
            Cancel
          </Button>
        </div>
      ) : (
        <div className="mt-1 text-xs">{status}</div>
      )}
    </div>
  );
}

function Composer({ busy, disabled, waiting, full, onSend, onStop }: { busy: boolean; disabled: boolean; waiting: boolean; full: boolean; onSend: (t: string) => Promise<void>; onStop: () => void }) {
  const [text, setText] = React.useState("");
  const ref = React.useRef<HTMLTextAreaElement>(null);
  const submit = () => {
    if (!text.trim() || busy || disabled) return;
    void onSend(text);
    setText("");
  };
  return (
    <div className="shrink-0 border-t p-3">
      {full && <p className="mb-2 text-xs text-muted-foreground">This chat is full. Start a new one to keep going.</p>}
      <div className="flex items-end gap-2 rounded-xl border bg-background px-3 py-2 focus-within:border-ring focus-within:ring-3 focus-within:ring-ring/50">
        <textarea
          ref={ref}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            }
          }}
          rows={1}
          maxLength={4000}
          disabled={disabled}
          placeholder={waiting ? "Approve or cancel above, or say something else" : "Ask or tell me what to do"}
          aria-label="Message the assistant"
          className="field-sizing-content max-h-40 min-h-6 flex-1 resize-none bg-transparent py-0.5 outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed"
        />
        {busy ? (
          <Button size="icon-sm" variant="secondary" onClick={onStop} aria-label="Stop">
            <SquareIcon className="size-3 fill-current" />
          </Button>
        ) : (
          <Button size="icon-sm" onClick={submit} disabled={!text.trim() || disabled} aria-label="Send">
            <ArrowUpIcon />
          </Button>
        )}
      </div>
    </div>
  );
}
