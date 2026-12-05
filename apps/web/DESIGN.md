# waba.cloud web design rules

> The design system (tokens, type, motion, components, cards) is in **DESIGN-SYSTEM.md** and shown at `/design`.
> New work follows it; the rules below describe the console and site as they are until they move over.

These rules are for the console (`app/app`). It uses one component library: **shadcn/ui** (`components/ui`, style
`radix-nova`). Add components with `npx shadcn@latest add <name>`. Don't hand-roll a control that exists there.

The public site (home, docs, status, sign-in: `app/(site)`) keeps the original waba.cloud design. Its CSS, markup and
scripts live in `lib/site` as they were on the server-rendered site, and `<LegacyPage>` renders them unchanged. Edit
them there; don't rebuild those pages with shadcn.

The docs (`/docs`, `/setup`, `/cookbook`, `/docs/api`) follow OpenAI's developer docs, built in `lib/site/docs.ts`:
a sidebar (Get started, Cookbook, API reference, More), the page with "Copy page" and "Markdown", and "On this page"
on the right. The API reference is one page per tool group (`/docs/api/<group>`): each tool's text and parameters
on the left, its request on the right. Content and the sidebar come from the API server (markdown, plus
`/docs/reference.json`), so agents read the same text.

## Look
- Ink and paper: neutral shadcn tokens, Geist, light and dark mode via `next-themes`.
- One accent: WhatsApp green (`bg-brand`, `text-brand`). Use it for the logo, live/healthy dots, checkmarks and the active nav item (`bg-brand-soft` + `text-brand-ink`, which reads on white). Never for buttons.
- Status colours are semantic tokens only: `brand` (healthy), `warning`, `destructive`. No raw palette classes in feature code.
- Icons: `lucide-react`, default stroke.

## Look
The console borrows Periskope admin's and the Perisclaw desktop app's visual language. The tokens live in
`app/globals.css` under `.console`, set on the `/app` root layout's `<body>`, so the public site is untouched.
- **Type:** Inter for the interface; Newsreader serif for page titles only (`PageHeader`, 28/34). Dense text is
  13px (`text-[13px]`; tailwind-merge drops a custom `text-xs13` next to a colour class). 11px uppercase
  semibold labels with wide tracking for eyebrows, table headers and sidebar section headings.
- **Surfaces:** a `#f4f4f5` canvas (`bg-canvas`). The sidebar sits on it, and the page is a white
  `rounded-xl` pane with no border or shadow. Cards are `rounded-xl border` with `shadow-card`, plus
  `shadow-floating` on hover when the whole card is a button.
- **Colour:** ink-black primary buttons, WhatsApp green (`brand-ink`, `brand-soft`) only for the active nav
  icon and brand moments. Status uses earth tones: `success`, `warning`, `danger`, `info`, each with a
  `-subtle` fill and a `-foreground` text colour. `StatusChip` is the tinted pill; `StatusDot` is the quiet
  dot plus word.
- **Pieces:** `IconTile` (a tinted rounded square around an icon), the borderless gray search field, filter
  pills (`bg-foreground` when chosen), list rows with an icon tile, a title and a 13px subline.

## Shell and navigation
The console layout (`app/app/(console)/layout.tsx`) is three columns: **[sidebar][page][agent panel]**.
- **Sidebar** (`components/console/shell.tsx`, 240px, always open): the workspace switcher on top (name, your
  role). Then Home, then each section as a small uppercase heading with its pages under it, every page with a
  16px line icon and a label. The active page is `text-brand-ink` on
  `bg-brand-soft`. At the bottom: your account menu (account, sign out) and the theme toggle.
- **Sections** live in `components/console/nav.ts`, the one place to add a page:
  Home · Messaging (Chats, Broadcasts, Templates, Blocklist) · Insights (Analytics, Logs) · Connectors (API, MCP,
  Webhooks) · Settings (Numbers, Team, Account). Detail pages light up their parent by path prefix (`/app/numbers/…` is
  Settings › Numbers); list anything else under `also`.
- **Phones** (<768px): the sidebar becomes a menu sheet behind a top bar, plus a row of the section's pages.
- **Agent panel** (`components/console/agent/agent-panel.tsx`): a 380px right column, a sheet on phones. That file
  owns all panel logic and exports `AgentProvider`, `AgentPanel`, `AgentToggle` and `useAgent()`. `PageHeader`
  puts `AgentToggle` at the top right of every page (the top bar has it on phones).

## Buttons or the agent
The console is for seeing; the agent is for doing anything that takes thought. Pick by what the action needs:

- **Direct** (a button, row-menu item or `ConfirmDialog`): one click on something already on screen, with
  nothing to fill in. Resend or cancel an invite, change a role, remove a member; pause, resume, continue or
  cancel a broadcast; test, pause, rotate or delete a webhook; send a delivery again; revoke a key, disconnect an
  app, sign out a session; take a number off the blocklist (the one exception to "nothing to fill in": the audit
  log needs a reason, so the confirm asks for one). Confirm anything that can't be undone or that starts sending.
- **Always direct**: secrets (API keys, signing secrets are shown once in `SecretDialog`) and emergency stops
  (pause), so nobody waits on a model to stop something.
- **The agent** (`AskButton`, or `AskMenuItem` in a row menu, from `components/console/ask.tsx`): anything that
  needs inputs or judgement. Invite someone, create or edit a template, start a broadcast, add a webhook, add to
  the blocklist, "why is this failing?", analysis questions. Both call `useAgent().ask(prompt)`, which opens the
  panel with that prompt. Write it as a clear instruction with the specifics the agent needs (an email, a name,
  an id). Empty states point to the agent the same way. Don't build a form for these.
- **No approval needed** (`DIRECT` in `apps/server/src/core/agent.ts`): changes that only record what the person
  said (setup answers, confirming a setup step) or prepare something they still complete themselves (the signup
  link, shown as a button). Everything else the agent does waits for an approval card.
- **Parity**: every direct action is also an MCP tool (team_*, broadcast_*, webhook_*, suppression_remove…), so
  an outside agent can do everything the console can. Add the tool first, then the button.

## Home and notices
- **Home** is notices, then the numbers as cards (`number-list.tsx`, after Periskope's phone list): the number,
  its name and kind, and one health word with a glowing dot (Healthy, Quality medium/low, Marketing paused, or the
  connection state). No tables for numbers: a workspace has at most a couple (2 by default; more is Enterprise).
  No numbers: one card, "Connect your WhatsApp number", with **Connect a number** (opens Meta's Embedded Signup
  window straight from the console; Home refreshes when the number is connected). With numbers: "1 / 2 numbers" and
  **Add a number** sit above the cards; at the limit the button points to Enterprise. The assistant is the right
  column (it opens by itself once per visit on wide screens). Nothing else.
- **One workspace per person.** There is no way to create a second one; the switcher only lists workspaces for
  someone invited into another.
- **Notices** (`notices` table, `components/console/home/notices.tsx`) are anything that needs a person's eyes:
  waba.cloud's live checks (failing webhook, low quality, restrictions: they go away once fixed), Meta problems
  (rejected or paused template, disconnect, account alert: cleared when Meta says it's fixed), and anything an AI
  agent posts with `notice_post`. Each has a `prompt`, so **Open with assistant** and **Open with your AI** (Claude,
  ChatGPT, or copy) go straight to work. Agents close them with `notice_resolve`; people dismiss them.

## Pages
- Every console page starts with `PageHeader`: one title, one line of context, **at most one primary action**
  (usually the page's one "ask the agent" button).
- Show what the person checks daily. Details live one click away (a detail page or a sheet), not on the overview.
- Empty states use `Empty` with one sentence and, if useful, one action.
- Tables for lists, `Card` only to group a small form or a summary. No cards inside cards.
- Feedback goes next to the control that caused it; use a toast only when the result shows up elsewhere.
- Test at 390px, 768px and 1440px.

## Data
- Server components read with `api()` from `lib/api.ts` (forwards the session cookie to the Express API).
- Client components change things with `mutate()` from `lib/mutate.ts`, then `router.refresh()`.
- The Express server (`apps/server`) owns auth, the console API (`/api/console/*`) and agent-readable markdown;
  `next.config.ts` rewrites those paths to it.
