# waba.cloud web design rules

> The design system (tokens, type, motion, components, cards) is in **DESIGN-SYSTEM.md** and shown at `/design`.
> New work follows it; the rules below describe the console and site as they are until they move over.

These rules are for the console (`app/app`). It uses one component library: **shadcn/ui** (`components/ui`, style
`radix-nova`). Add components with `npx shadcn@latest add <name>`. Don't hand-roll a control that exists there.

The public site (home, docs, status, sign-in: `app/(site)`) keeps the original waba.cloud design. Its CSS, markup and
scripts live in `lib/site` as they were on the server-rendered site, and `<LegacyPage>` renders them unchanged. Edit
them there; don't rebuild those pages with shadcn.

The docs (`/docs`, `/setup`, `/cookbook`, `/docs/api`) are on the design system (DESIGN-SYSTEM.md): `app/(docs)`
with `components/docs` (shell, markdown renderer) and `components/ds`. Content comes from the API server (markdown,
plus `/docs/reference.json` for the sidebar, cookbook index and API pages), so agents read the same text.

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
- **Menus** (`components/ui/dropdown-menu.tsx`, `select.tsx`) have room to breathe, like Periskope's: items are
  36px tall (`min-h-9 py-2`), `px-3`, 10px between icon and label (`gap-2.5`), `rounded-lg`, inside a
  `rounded-xl` menu with 6px padding (`p-1.5`). Set spacing there, not per menu; a menu only sets its width.

## Shell and navigation
The console layout (`app/app/(console)/layout.tsx`) is three columns: **[sidebar][page][agent panel]**.
- **Sidebar** (`components/console/shell.tsx`, 240px, always open): the logo and workspace name on top, or
  "waba.cloud" while the workspace still has the automatic name from a personal email signup (`/me` sends
  `workspace.personal`). It's a label, not a menu; it only becomes a switcher for someone invited into a second
  workspace. Then Home, then each section as a small uppercase heading with its pages under it, every page with a
  16px line icon and a label. The active page is `text-brand-ink` on
  `bg-brand-soft`. At the bottom: your account menu (account, sign out) and the theme toggle.
- **Sections** live in `components/console/nav.ts`, the one place to add a page:
  Home · Messaging (Chats, Broadcasts, Templates, Blocklist) · Insights (Analytics, Logs) · Connectors (API, MCP,
  Webhooks) · Settings (Numbers, Team, Account). Detail pages light up their parent by path prefix (`/app/numbers/…` is
  Settings › Numbers); list anything else under `also`.
- **Phones** (<768px): the sidebar becomes a menu sheet behind a top bar, plus a row of the section's pages.
- **Agent panel** (`components/console/agent/agent-panel.tsx`): a right column, open by default from 1100px up
  (340px wide, 380px from 1280px, 420px from 1600px); narrower screens get it as a sheet. Its header button hides it, and the choice is
  remembered per browser (localStorage `waba.agent`). That file owns all panel logic and exports `AgentProvider`,
  `AgentPanel`, `AgentToggle`, `AssistantReopen` and `useAgent()`.
- **Top right of every page** (`PageHeader`): the page's action, then **Set up with your AI**
  (`components/console/setup-with-ai.tsx`): Open in ChatGPT, Claude or Grok, or Copy prompt, with a prompt that
  connects waba.cloud's MCP server and asks for help with that page's job (`task` in `nav.ts`). The links and
  prompts live in `lib/ai-apps.ts`, shared with the site's home page and notices (`components/ai/open-with-ai.tsx`).
  While the panel is hidden, `AssistantReopen` sits next to it. The top bar has the assistant on phones.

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
  window straight from the console; Home refreshes when the number is connected). With numbers: **Add a number**
  sits above the cards (and is the primary action on Numbers). At the workspace's limit (`number_allowance`, the
  same count that makes the API refuse with `number_limit`) it opens a dialog that offers Enterprise instead.
  The assistant is the right column. Nothing else.
- **One workspace per person.** There is no way to create a second one; the switcher only lists workspaces for
  someone invited into another.
- **Notices** (`notices` table, `components/console/home/notices.tsx`) are anything that needs a person's eyes:
  waba.cloud's live checks (failing webhook, low quality, restrictions: they go away once fixed), Meta problems
  (rejected or paused template, disconnect, account alert: cleared when Meta says it's fixed), and anything an AI
  agent posts with `notice_post`. Each has a `prompt`, so **Open with assistant** and **Open with your AI** (ChatGPT,
  Claude, Grok, or copy) go straight to work. Agents close them with `notice_resolve`; people dismiss them.

## Pages
- Every console page starts with `PageHeader`: one title, one line of context, **at most one primary action**
  (usually the page's one "ask the agent" button).
- Page content uses the full width of the page column, like the header, so the header's buttons and the content
  share one right edge. Don't cap a page's content with `max-w-*`; let long table cells truncate instead.
- Tables must fit the page area without sideways scrolling, whether the assistant is open or not (the page can
  be about 450px wide). `<main>` is a container (`@container`), so hide secondary columns with container queries,
  not viewport breakpoints: `@max-lg:hidden` (under 512px), `@max-xl:hidden` (576px), `@max-2xl:hidden` (672px),
  `@max-3xl:hidden` (768px). Keep the primary column and the row actions; truncate long text with a `title`.
- Show what the person checks daily. Details live one click away (a detail page, a centred dialog, or a row
  that expands in place), not on the overview.
- **Table columns** (`components/ui/table.tsx` gives every cell 14px on each side, so columns sit 28px apart):
  the primary column (contact, template, endpoint, email…) and other free text (a message, a reason, a target,
  a key or URL) are left-aligned. Short values are centred, heading and cells alike: status, window, health,
  role, category, quality, counts, durations, dates and times ("First contacted", "Last activity", "When"),
  and short fixed-width values such as a phone number. A row's actions column is right-aligned. Never mix: two
  date columns side by side get the same alignment.
  - Exception: tables made for comparing numbers (Analytics, a number's template stats) right-align their
    count and percentage columns, with `tabular-nums`, so digits line up.
  - The free-text column that matters most (Chats' last message, a log's message) takes the spare width
    (`w-full max-w-0`, truncating); the short columns size to their content (`w-px` on the heading).
  - Times in table cells use `<When at={…}>` (`components/console/when.tsx`): compact ("5m ago", "5h ago",
    "yesterday", "3d ago", then "12 Mar") with the full date and time in a tooltip. Use `ago()` in sentences.
  - Keep cells short and put the full wording in a `title`: the Chats window cell is just "18h left" or
    "Closed" next to its dot.
- **Contact avatars** use `ContactAvatar` (`components/console/contact-avatar.tsx`) wherever a contact appears:
  initials, or a person icon when there's no name, on one of 8 muted tints (green, teal, sky, indigo, plum,
  rose, amber, olive) picked by a hash of the contact's number, so a person has the same colour everywhere.
  Each tint is a soft fill with a darker ink of the same hue (`--avatar-N-bg` / `--avatar-N-fg` in
  `globals.css`, light and dark), all at least 5:1 (AA). No grey circles, and no raw palette classes.
- **Nothing covers the assistant.** No right-hand sheets or slide-overs for details while the assistant is
  docked: use a centred `Dialog` (template details) or a row that expands in place. Dialogs centre themselves in
  the space left of the docked panel and their overlay stops at its edge (`--assistant-w`, set by
  `AgentPanel`), so the assistant stays in view. The only side sheets are the assistant itself below 1100px and
  the phone menu on the left. A dialog action that hands off to the assistant closes the dialog and either asks
  (`useAgent().ask`, sends) or prefills (`useAgent().prefill`, puts the prompt in the box, focused, for the
  person to finish).
- Empty states use `Empty` with one sentence and, if useful, one action.
- Tables for lists, `Card` only to group a small form or a summary. No cards inside cards.
- Feedback goes next to the control that caused it; use a toast only when the result shows up elsewhere.
- Test at 390px, 768px and 1440px.

## Data
- Server components read with `api()` from `lib/api.ts` (forwards the session cookie to the Express API).
- Client components change things with `mutate()` from `lib/mutate.ts`, then `router.refresh()`.
- The Express server (`apps/server`) owns auth, the console API (`/api/console/*`) and agent-readable markdown;
  `next.config.ts` rewrites those paths to it.
