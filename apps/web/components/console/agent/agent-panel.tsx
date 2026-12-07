"use client";

/**
 * The console assistant: a panel on the right that manages the workspace through the same tools agents
 * use over MCP. Reads run on their own and show as a muted line; every change waits for Approve.
 *
 *   <AgentProvider>…<AgentPanel /></AgentProvider>   mount once, beside the page
 *   <AgentToggle /> / <AssistantReopen />           open and close it (the side column is open by default)
 *   useAgent().ask("Invite a teammate")              opens it and sends a prompt
 *   useAgent().prefill("Edit the template …")         opens it with the prompt in the box, focused, for the person to finish
 */
import * as React from "react";
import { useRouter } from "next/navigation";
import { ArrowRightIcon, ArrowUpIcon, CheckIcon, ChevronRightIcon, CopyIcon, ExternalLinkIcon, HistoryIcon, Loader2Icon, ShieldCheckIcon, SparklesIcon, SquareIcon, SquarePenIcon, XIcon, PanelRightCloseIcon, PanelRightOpenIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Sheet, SheetContent, SheetDescription, SheetTitle } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { AnimatedShinyText } from "@/components/ui/animated-shiny-text";
import { Markdown } from "./markdown";
import { AgentError, createThread, getThread, listThreads, streamTurn, type AgentEvent, type AgentItem, type ThreadInfo } from "./agent-client";

// ───────────────────────────── State ─────────────────────────────

type Availability = "unknown" | "ready" | "unavailable";

interface AgentState {
  open: boolean;
  setOpen: (open: boolean) => void;
  ask: (prompt: string) => void;
  prefill: (prompt: string) => void;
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
  /** Text to put in the composer and focus, waiting until the composer takes it. */
  draft: string | null;
  takeDraft: () => void;
}

const AgentContext = React.createContext<(AgentState & { panel: PanelState }) | null>(null);

const UNCONFIGURED = "The assistant isn't configured on this server.";
const STORE = "waba.agent";

/** The panel stays beside the page from this width up; narrower screens open it as a sheet when asked. */
const WIDE = "(min-width: 1100px)";

function remember(v: { thread?: string | null; collapsed?: boolean }) {
  try {
    const cur = JSON.parse(localStorage.getItem(STORE) ?? "{}");
    localStorage.setItem(STORE, JSON.stringify({ ...cur, ...v }));
  } catch {}
}
function recall(): { thread?: string | null; collapsed?: boolean } {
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

  // Open beside the page by default on wide screens, unless this browser collapsed it last time. Read after
  // mounting: the server can't know the screen width or localStorage, and the first render has to match it.
  React.useEffect(() => {
    const restore = () => setOpenState(window.matchMedia(WIDE).matches && !recall().collapsed);
    restore();
  }, []);
  const setOpen = React.useCallback((v: boolean) => {
    setOpenState(v);
    // Only the side column's state is remembered; the sheet on narrow screens always starts closed.
    if (window.matchMedia(WIDE).matches) remember({ collapsed: !v });
  }, []);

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
      // An approved change can alter what the page shows (a number disconnected, a template added): reload it.
      if (approve) router.refresh();
    },
    [run, router],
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

  const [draft, setDraft] = React.useState<string | null>(null);
  const prefill = React.useCallback(
    (prompt: string) => {
      setOpen(true);
      setDraft(prompt);
    },
    [setOpen],
  );
  const takeDraft = React.useCallback(() => setDraft(null), []);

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
    draft,
    takeDraft,
  };
  return <AgentContext.Provider value={{ open, setOpen, ask, prefill, panel }}>{children}</AgentContext.Provider>;
}

function useAgentContext() {
  const c = React.useContext(AgentContext);
  if (!c) throw new Error("useAgent needs an <AgentProvider>.");
  return c;
}

/** Open, close or prompt the assistant from anywhere in the console. */
export function useAgent(): Pick<AgentState, "open" | "setOpen" | "ask" | "prefill"> {
  const { open, setOpen, ask, prefill } = useAgentContext();
  return { open, setOpen, ask, prefill };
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

/** At the top right of a page while the side panel is collapsed: brings it back. Hidden while it's open. */
export function AssistantReopen({ className }: { className?: string }) {
  const { open, setOpen } = useAgent();
  if (open) return null;
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="outline" size="icon" className={className} onClick={() => setOpen(true)} aria-label="Show the assistant">
          <PanelRightOpenIcon />
        </Button>
      </TooltipTrigger>
      <TooltipContent>Show the assistant</TooltipContent>
    </Tooltip>
  );
}

// ───────────────────────────── Panel ─────────────────────────────

/**
 * While the panel is docked, its width is `--assistant-w` on <html>. Dialogs centre themselves in the space
 * left of it and their overlay stops at its edge, so nothing covers the assistant.
 */
function useDockedWidth() {
  const ro = React.useRef<ResizeObserver | null>(null);
  return React.useCallback((el: HTMLElement | null) => {
    const root = document.documentElement;
    ro.current?.disconnect();
    ro.current = null;
    if (!el) {
      root.style.removeProperty("--assistant-w");
      return;
    }
    const set = () => root.style.setProperty("--assistant-w", `${el.offsetWidth}px`);
    set();
    ro.current = new ResizeObserver(set);
    ro.current.observe(el);
  }, []);
}

function useWide() {
  const [wide, setWide] = React.useState<boolean | null>(null);
  React.useEffect(() => {
    const mq = window.matchMedia(WIDE);
    const on = () => setWide(mq.matches);
    on();
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return wide;
}

/** The panel: a column beside the page on wide screens (open unless collapsed), a sheet on narrower ones. */
export function AgentPanel() {
  const { open, setOpen } = useAgentContext();
  const wide = useWide();
  const docked = useDockedWidth();
  if (wide === null) return null;
  if (wide) {
    if (!open) return null;
    return (
      <aside ref={docked} aria-label="Assistant" className="sticky top-0 hidden h-svh w-[340px] shrink-0 py-2 pr-2 min-[1100px]:block min-[1280px]:w-[380px] min-[1600px]:w-[420px]">
        <div className="flex h-full flex-col overflow-hidden rounded-xl bg-background">
          <PanelBody onClose={() => setOpen(false)} collapse />
        </div>
      </aside>
    );
  }
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent side="right" showCloseButton={false} className="w-full gap-0 p-0 sm:max-w-[440px]">
        <SheetTitle className="sr-only">Assistant</SheetTitle>
        <SheetDescription className="sr-only">Manage this workspace by chatting. Changes wait for your approval.</SheetDescription>
        <PanelBody onClose={() => setOpen(false)} />
      </SheetContent>
    </Sheet>
  );
}

const SUGGESTIONS = ["Create a template", "Reply to my latest chat", "How are my numbers doing?", "Invite a teammate"];

type ToolItem = Extract<AgentItem, { kind: "tool" }>;
/** Consecutive tool calls fold into one "Checked …" line, like a reasoning summary. */
type Block = { kind: "steps"; tools: ToolItem[] } | { kind: "item"; item: AgentItem; index: number };

function blocks(items: AgentItem[]): Block[] {
  const out: Block[] = [];
  items.forEach((item, index) => {
    const prev = out.at(-1);
    if (item.kind === "tool" && !item.link) {
      if (prev?.kind === "steps") prev.tools.push(item);
      else out.push({ kind: "steps", tools: [item] });
    } else out.push({ kind: "item", item, index });
  });
  return out;
}

function IconButton({ label, onClick, disabled, children }: { label: string; onClick?: () => void; disabled?: boolean; children: React.ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-foreground" onClick={onClick} disabled={disabled} aria-label={label}>
          {children}
        </Button>
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

function PanelBody({ onClose, collapse }: { onClose: () => void; collapse?: boolean }) {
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
  const bs = blocks(items);

  return (
    <div className="flex h-full min-h-0 flex-col text-sm">
      <header className="flex h-12 shrink-0 items-center gap-0.5 px-3">
        <h2 className="mr-auto truncate pl-1 font-medium" title={thread?.title || undefined}>
          {thread?.title && items.length > 0 ? thread.title : "Assistant"}
        </h2>
        <IconButton label="New chat" onClick={panel.newChat} disabled={availability === "unavailable"}>
          <SquarePenIcon />
        </IconButton>
        <DropdownMenu modal={false} onOpenChange={(o) => o && void panel.loadRecent()}>
          <Tooltip>
            <TooltipTrigger asChild>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon-sm" className="text-muted-foreground hover:text-foreground" disabled={availability === "unavailable"} aria-label="Recent chats">
                  <HistoryIcon />
                </Button>
              </DropdownMenuTrigger>
            </TooltipTrigger>
            <TooltipContent>Recent chats</TooltipContent>
          </Tooltip>
          <DropdownMenuContent align="end" className="w-64">
            <DropdownMenuLabel>Recent chats</DropdownMenuLabel>
            {recent.length === 0 && <p className="px-3 py-2 text-muted-foreground">Nothing yet.</p>}
            {recent.slice(0, 12).map((t) => (
              <DropdownMenuItem key={t.id} onSelect={() => void panel.openThread(t.id)} className={cn(t.id === thread?.id && "bg-accent")}>
                <span className="truncate">{t.title}</span>
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
        <IconButton label={collapse ? "Hide the assistant" : "Close"} onClick={onClose}>
          {collapse ? <PanelRightCloseIcon /> : <XIcon />}
        </IconButton>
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
            className="min-h-0 flex-1 overflow-y-auto px-5 pt-2 pb-6"
            aria-live="polite"
          >
            {items.length === 0 ? (
              <Empty onPick={(s) => void panel.send(s)} disabled={availability !== "ready" || busy} />
            ) : (
              <div className="flex flex-col gap-5">
                {bs.map((b, i) =>
                  b.kind === "steps" ? (
                    <Steps key={`s${i}`} tools={b.tools} live={busy && i === bs.length - 1} />
                  ) : (
                    <Item key={b.index} item={b.item} onDecide={panel.decide} busy={busy} final={(!busy || b.index < items.length - 1) && (items[b.index + 1] === undefined || items[b.index + 1]!.kind === "user")} />
                  ),
                )}
                {thinking && <Thinking />}
              </div>
            )}
          </div>
          <Composer busy={busy} disabled={availability !== "ready" || !!thread?.full} waiting={waiting} full={!!thread?.full} draft={panel.draft} onDraftTaken={panel.takeDraft} onSend={panel.send} onStop={panel.stop} />
        </>
      )}
    </div>
  );
}

function Thinking() {
  return (
    <p className="text-[13.5px]">
      <AnimatedShinyText className="mx-0" shimmerWidth={80}>
        Working…
      </AnimatedShinyText>
    </p>
  );
}

function Empty({ onPick, disabled }: { onPick: (s: string) => void; disabled: boolean }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-6 pb-10 text-center">
      <div className="space-y-1.5">
        <p className="text-xl font-medium tracking-[-0.01em]">What can I help with?</p>
        <p className="mx-auto max-w-72 text-[13px] text-muted-foreground">Your team, numbers, templates, chats, broadcasts and webhooks. Changes wait for your approval.</p>
      </div>
      <div className="flex max-w-80 flex-wrap justify-center gap-2">
        {SUGGESTIONS.map((s) => (
          <button
            key={s}
            type="button"
            disabled={disabled}
            onClick={() => onPick(s)}
            className="rounded-full border px-3.5 py-1.5 text-[13px] text-muted-foreground transition-colors duration-150 hover:bg-muted hover:text-foreground active:scale-[0.97] disabled:opacity-50"
          >
            {s}
          </button>
        ))}
      </div>
    </div>
  );
}

/** "Checked your numbers ›": what the assistant looked at, folded; open it to see each step. */
function Steps({ tools, live }: { tools: ToolItem[]; live: boolean }) {
  const [open, setOpen] = React.useState(false);
  const failed = tools.filter((t) => !t.ok).length;
  const title = tools.length === 1 ? tools[0]!.label : `Took ${tools.length} steps${failed ? `, ${failed} didn't work` : ""}`;
  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen(!open)}
        aria-expanded={open}
        className="group flex items-center gap-1 text-[13.5px] text-muted-foreground transition-colors hover:text-foreground"
      >
        {live ? (
          <AnimatedShinyText className="mx-0" shimmerWidth={80}>
            {title}
          </AnimatedShinyText>
        ) : (
          <span className={cn(failed && tools.length === 1 && "text-destructive/80")}>{title}</span>
        )}
        <ChevronRightIcon className={cn("size-3.5 transition-transform duration-150", open && "rotate-90")} aria-hidden />
      </button>
      {open && (
        <ul className="mt-2 space-y-1.5 border-l pl-3">
          {tools.map((t) => (
            <li key={t.id} className={cn("flex items-center gap-1.5 text-[13px] text-muted-foreground", !t.ok && "text-destructive/80")}>
              {t.ok ? <CheckIcon className="size-3" aria-hidden /> : <XIcon className="size-3" aria-hidden />}
              {t.ok ? t.label : `${t.label} (didn't work)`}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function CopyText({ text }: { text: string }) {
  const [done, setDone] = React.useState(false);
  return (
    <IconButton
      label={done ? "Copied" : "Copy"}
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(text);
          setDone(true);
          setTimeout(() => setDone(false), 1400);
        } catch {}
      }}
    >
      {done ? <CheckIcon /> : <CopyIcon />}
    </IconButton>
  );
}

function Item({ item, onDecide, busy, final }: { item: AgentItem; onDecide: (id: string, approve: boolean) => void; busy: boolean; final: boolean }) {
  switch (item.kind) {
    case "user":
      return <div className="ml-10 self-end rounded-[20px] bg-foreground px-4 py-2.5 text-[14px] leading-relaxed whitespace-pre-wrap text-background">{item.text}</div>;
    case "assistant":
      return (
        <div>
          <div className="text-[14px] leading-[1.7] break-words">
            <Markdown text={item.text} />
          </div>
          {final && (
            <div className="-ml-1.5 mt-1 flex">
              <CopyText text={item.text} />
            </div>
          )}
        </div>
      );
    case "tool":
      return (
        <a
          href={item.link!.url}
          target="_blank"
          rel="noopener noreferrer"
          className="flex items-center justify-between gap-3 rounded-2xl border bg-background px-3.5 py-3 transition-colors hover:bg-muted/50"
        >
          <span className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-lg bg-brand-soft text-brand-ink">
              <ExternalLinkIcon className="size-4" aria-hidden />
            </span>
            <span>
              <span className="block font-medium">{item.link!.label}</span>
              <span className="block text-xs text-muted-foreground">Opens Meta&rsquo;s signup in a new tab. Link works for 24 hours.</span>
            </span>
          </span>
          <ArrowRightIcon className="size-4 text-muted-foreground" aria-hidden />
        </a>
      );
    case "notice":
      return <p className="rounded-xl bg-destructive/5 px-3.5 py-2.5 text-destructive">{item.text}</p>;
    case "action":
      return <ActionCard item={item} onDecide={onDecide} busy={busy} />;
  }
}

/** A change waiting for the person: what it will do, Approve or Cancel. Once decided it shrinks to one line. */
function ActionCard({ item, onDecide, busy }: { item: Extract<AgentItem, { kind: "action" }>; onDecide: (id: string, approve: boolean) => void; busy: boolean }) {
  if (item.status !== "pending") {
    const [icon, text] = {
      running: [
        <Loader2Icon key="i" className="size-3.5 animate-spin" aria-hidden />,
        <AnimatedShinyText key="t" className="mx-0" shimmerWidth={80}>
          {item.summary}
        </AnimatedShinyText>,
      ],
      done: [
        <span key="i" className="flex size-4 items-center justify-center rounded-full bg-foreground text-background">
          <CheckIcon className="size-2.5" strokeWidth={3} aria-hidden />
        </span>,
        <span key="t" className="text-foreground">
          {item.summary}
        </span>,
      ],
      declined: [
        <XIcon key="i" className="size-3.5" aria-hidden />,
        <span key="t" className="line-through decoration-muted-foreground/40">
          {item.summary}
        </span>,
      ],
      failed: [
        <XIcon key="i" className="size-3.5 text-destructive" aria-hidden />,
        <span key="t" className="text-destructive">
          {item.error ? `${item.summary}: ${item.error}` : `${item.summary} didn't work`}
        </span>,
      ],
    }[item.status];
    // The icon sits in a box one line tall, so it centres on the first line however the text wraps.
    return (
      <p className="flex items-start gap-2.5 text-[13.5px] leading-5 text-muted-foreground">
        <span className="flex h-5 w-4 shrink-0 items-center justify-center">{icon}</span>
        {text}
      </p>
    );
  }
  return (
    <div className="rounded-2xl border bg-background p-4 shadow-[0_1px_2px_rgb(0_0_0/0.04),0_4px_16px_-4px_rgb(0_0_0/0.08)]">
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <ShieldCheckIcon className="size-3.5" aria-hidden />
        Needs your approval
      </p>
      <p className="mt-1.5 text-[14px] font-medium leading-snug">{item.summary}</p>
      <div className="mt-3.5 flex gap-2">
        <Button size="sm" className="rounded-full px-4" onClick={() => onDecide(item.id, true)} disabled={busy}>
          Approve
        </Button>
        <Button size="sm" variant="ghost" className="rounded-full px-4 text-muted-foreground" onClick={() => onDecide(item.id, false)} disabled={busy}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

function Composer({ busy, disabled, waiting, full, draft, onDraftTaken, onSend, onStop }: { busy: boolean; disabled: boolean; waiting: boolean; full: boolean; draft: string | null; onDraftTaken: () => void; onSend: (t: string) => Promise<void>; onStop: () => void }) {
  const [text, setText] = React.useState("");
  const ref = React.useRef<HTMLTextAreaElement>(null);
  // A prefilled prompt: put it in the box and focus it with the caret at the end, ready to finish and send.
  // A frame later, so a closing dialog has given up focus first. Not cancelled on cleanup: taking the draft
  // re-runs this effect straight away.
  React.useEffect(() => {
    if (draft === null) return;
    onDraftTaken();
    requestAnimationFrame(() => {
      setText(draft);
      requestAnimationFrame(() => {
        const el = ref.current;
        if (!el) return;
        el.focus();
        el.setSelectionRange(el.value.length, el.value.length);
      });
    });
  }, [draft, onDraftTaken]);
  const submit = () => {
    if (!text.trim() || busy || disabled) return;
    void onSend(text);
    setText("");
  };
  return (
    <div className="shrink-0 px-3 pb-3">
      {full && <p className="mb-2 px-1 text-xs text-muted-foreground">This chat is full. Start a new one to keep going.</p>}
      <div
        className="rounded-[22px] border bg-background px-4 pt-3 pb-2.5 shadow-[0_1px_2px_rgb(0_0_0/0.04),0_6px_24px_-6px_rgb(0_0_0/0.10)] transition-shadow focus-within:shadow-[0_1px_2px_rgb(0_0_0/0.05),0_8px_28px_-6px_rgb(0_0_0/0.14)]"
        onClick={() => ref.current?.focus()}
      >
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
          placeholder={waiting ? "Approve or cancel above, or say something else" : "Ask anything about your workspace"}
          aria-label="Message the assistant"
          className="field-sizing-content block max-h-40 min-h-11 w-full resize-none bg-transparent text-[14px] leading-relaxed outline-none placeholder:text-muted-foreground/80 disabled:cursor-not-allowed"
        />
        <div className="flex items-center justify-between">
          <span className="text-[11.5px] text-muted-foreground/80">Changes wait for your approval</span>
          {busy ? (
            <button type="button" onClick={onStop} aria-label="Stop" className="flex size-8 items-center justify-center rounded-full bg-foreground text-background transition-transform active:scale-[0.94]">
              <SquareIcon className="size-3 fill-current" />
            </button>
          ) : (
            <button
              type="button"
              onClick={submit}
              disabled={!text.trim() || disabled}
              aria-label="Send"
              className="flex size-8 items-center justify-center rounded-full bg-foreground text-background transition-[opacity,transform] active:scale-[0.94] disabled:opacity-25"
            >
              <ArrowUpIcon className="size-4" strokeWidth={2.25} />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
