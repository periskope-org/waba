# waba.cloud web design rules

These rules are for the console (`app/app`). It uses one component library: **shadcn/ui** (`components/ui`, style
`radix-nova`). Add components with `npx shadcn@latest add <name>`. Don't hand-roll a control that exists there.

The public site (home, docs, status, sign-in: `app/(site)`) keeps the original waba.cloud design. Its CSS, markup and
scripts live in `lib/site` as they were on the server-rendered site, and `<LegacyPage>` renders them unchanged. Edit
them there; don't rebuild those pages with shadcn.

## Look
- Ink and paper: neutral shadcn tokens, Geist, light and dark mode via `next-themes`.
- One accent: WhatsApp green (`bg-brand`, `text-brand`). Use it for the logo, live/healthy dots, checkmarks and the active nav item (`bg-brand-soft` + `text-brand-ink`, which reads on white). Never for buttons.
- Status colours are semantic tokens only: `brand` (healthy), `warning`, `destructive`. No raw palette classes in feature code.
- Icons: `lucide-react`, default stroke.

## Shell and navigation
The console layout (`app/app/(console)/layout.tsx`) is four columns: **[rail][section column][page][agent panel]**.
- **Rail** (`components/console/shell.tsx`, 48px): the workspace avatar on top (opens the workspace switcher and
  shows your role), then one 20px line icon per section, no labels. The active icon sits on `bg-brand-soft` in
  `text-brand-ink`. Hovering shows a tooltip card: bold title plus one line of description. At the bottom: the
  theme toggle, then your avatar (email, account, sign out).
- **Section column** (208px): only for sections with more than one page. Small muted group headings with an icon,
  and indented items under them; the active item is `text-brand-ink` on `bg-brand-soft`. Single pages have none.
- **Sections** live in `components/console/nav.ts`, the one place to add a page:
  Home · Broadcasts · Templates · Insights (Analytics, Logs, Blocklist) · Connectors (API, MCP, Webhooks) ·
  Settings (Numbers, Account, Team). Detail pages light up their parent by path prefix (`/app/numbers/…` is
  Settings › Numbers); list anything else under `also`.
- **Phones** (<768px): the rail and column become a top bar with a menu sheet, plus a row of the section's pages.
- **Agent panel** (`components/console/agent/agent-panel.tsx`): a 380px right column, a sheet on phones. That file
  owns all panel logic and exports `AgentProvider`, `AgentPanel`, `AgentToggle` and `useAgent()`. `PageHeader`
  puts `AgentToggle` at the top right of every page (the top bar has it on phones).

## Ask the agent
The console shows things; the agent does things. A page keeps only what a person must do themselves:
- creating and revoking API keys (the secret is shown once),
- copy buttons, filters, and links to detail pages.

Everything else (invite, change a role, add a webhook, pause a broadcast, add to the blocklist, edit a template…)
is an `AskButton` or, in a row menu, an `AskMenuItem` (`components/console/ask.tsx`). Both call
`useAgent().ask(prompt)`, which opens the panel with that prompt. Write the prompt as a clear instruction with
the specifics the agent needs (an email, a name, an id): `Resend the invite to x@y.com`. Empty states point to
the agent the same way. Don't add a dialog or form for something the agent can do.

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
