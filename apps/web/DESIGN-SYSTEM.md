---
version: 1
name: waba.cloud
description: "Ink on paper with one green accent used scarcely. Hierarchy from a ladder of surfaces and hairlines, not shadows or colour. Inter with optical sizing, tight at the top and calm in the body. Motion under 300ms, ease-out, only where it says something. One system for the site, the docs and the console."
references:
  - "Linear (linear.app, linear.app/docs): restraint, the surface ladder, one accent"
  - "OpenAI developer docs: docs layout, quickstart card, build-path cards"
  - "Emil Kowalski, 'why your UI feels cheap': motion rules"
  - "Lauren (poteto), '12 words': coyote time, hitstop, impact frame, perceived latency"
showcase: "/design"
code:
  tokens: "apps/web/app/globals.css (the @theme block and .ds)"
  components: "apps/web/components/ds"
  effects: "apps/web/components/ui (Magic UI: magic-card, border-beam, shine-border, number-ticker, animated-shiny-text, dot-pattern, animated-beam, marquee)"

colors:
  # name: [light, dark]  utility
  canvas: ["#ffffff", "#08090a"]        # bg-background
  surface: ["#fbfbfb", "#0f1011"]       # bg-surface      cards, sidebar, code
  surface-2: ["#f4f4f5", "#161718"]     # bg-surface-2    hover, inset, quiet fill
  surface-3: ["#ececee", "#1d1e20"]     # bg-surface-3    selected, pressed
  line: ["#ebebed", "#1f2023"]          # border-line     every hairline
  line-strong: ["#dcdce0", "#2d2e33"]   # border-line-strong  inputs, secondary buttons
  ink: ["#0c0c0d", "#f7f8f8"]           # text-ink        titles, primary text, primary button
  ink-2: ["#46474c", "#c3c6cc"]         # text-ink-2      body
  ink-3: ["#76777e", "#8a8f98"]         # text-ink-3      secondary, captions, icons
  ink-4: ["#a5a6ac", "#5b5f66"]         # text-ink-4      placeholder, line numbers, disabled
  brand: ["#15803d", "#15803d"]         # the logo only (Periskope green)
  brand-ink: ["#128c4a", "#3ddc84"]     # text-brand-ink  focus ring, live, the one hero CTA
  brand-tint: ["brand-ink 9%", "brand-ink 12%"]  # bg-brand-tint
  ok: ["#1f8f50", "#4cc77f"]            # text-ok / bg-ok-tint
  warn: ["#b26b00", "#e3a646"]          # text-warn / bg-warn-tint
  bad: ["#cf3b2d", "#f0705f"]           # text-bad / bg-bad-tint
  info: ["#3f65a8", "#86a6dc"]          # text-info / bg-info-tint

typography:
  family: { sans: "Inter (optical sizing, cv11 ss03)", mono: "Geist Mono" }
  # utility: size / line-height · weight · tracking
  text-display: "56 / 1.05 · 600 · -0.035em"   # one per marketing page
  text-title-1: "40 / 1.10 · 600 · -0.03em"    # docs home, pricing figures
  text-title-2: "32 / 1.15 · 600 · -0.025em"   # page titles
  text-title-3: "24 / 1.25 · 600 · -0.02em"    # sections
  text-title-4: "17 / 1.35 · 600 · -0.012em"   # card titles, sub-sections
  text-lead: "17 / 1.60 · 400 · -0.011em"      # the sentence under a title
  text-body: "15 / 1.65 · 400 · -0.006em"      # docs and marketing prose
  text-ui: "14 / 1.45 · 400-500"               # buttons, nav, inputs, console tables
  text-small: "13 / 1.45 · 400-500"            # meta, dense console
  text-caption: "12 / 1.40 · 400-500"          # badges, footnotes
  text-eyebrow: "12 / 1.30 · 500 · +0.01em"    # sentence-case labels above titles
  text-code: "13 / 1.65 · Geist Mono"

spacing: [4, 8, 12, 16, 20, 24, 32, 40, 48, 64, 96]
rounded: { tag: 6, control: 8, card: 12, panel: 16, full: 9999 }
elevation:
  page: "surfaces + 1px hairlines, no shadow"
  float: "shadow-float: menus, popovers, dialogs, toasts only"
motion:
  durations: { press: 120, hover: 120-150, tooltip: 150, menu: 180, dialog: 240, max: 300 }
  ease-snappy: "cubic-bezier(0.23, 1, 0.32, 1)"   # enter, exit, press (default)
  ease-move: "cubic-bezier(0.77, 0, 0.175, 1)"    # things on screen changing place
  ease-drawer: "cubic-bezier(0.32, 0.72, 0, 1)"
  press-scale: 0.97
  enter-scale: 0.96
  never: ["ease-in", "scale(0)", "animating layout properties", "animating keyboard-triggered or 100x/day actions"]
---

# waba.cloud design system

Open **/design** to see every token, component and card on one page, in light and dark.

## Principles

1. **Restraint is the brand.** One accent (WhatsApp green), used for the logo, the focus ring, live state and the
   single conversion action on a marketing page. If green appears twice on a screen, one of them is wrong.
2. **Surfaces, not shadows.** Depth is canvas → surface → surface-2 → surface-3 with 1px hairlines. Only what floats
   above the page and will go away (menus, popovers, dialogs, toasts) casts `shadow-float`.
3. **Ink carries meaning.** The current nav item, the selected tab, the key number: ink and weight. Colour is for
   status only (ok, warn, bad, info).
4. **Fast, or not at all.** Under 300ms, ease-out, transform and opacity only. Anything people do many times a day
   (typing, keyboard shortcuts, switching tabs, opening the command menu) does not animate.
5. **Forgive the user.** Grace periods, hit areas of 32px or more, Undo instead of "Are you sure?" for anything
   reversible.
6. **One component per job.** Pick a card or control by its job. Don't add a variant for one screen; if a job is
   missing, add it here first.

## Color

- Use the role utilities: `bg-surface-2`, `text-ink-3`, `border-line`. Never a raw hex or a Tailwind palette class
  (`text-gray-500`, `bg-green-600`) in feature code.
- Text on canvas: titles `ink`, body `ink-2`, secondary `ink-3`, placeholders and line numbers `ink-4`.
- Status pairs a colour with its tint: `text-warn` on `bg-warn-tint`. Never a status colour as a fill for a big area.
- Brand green (`#15803d`, Periskope green) is the logo. Everywhere else use `brand-ink`, which reads on white and on black.
- Dark mode is not inverted light mode: the canvas is `#08090a` (never `#000`), surfaces step up by ~3% each.

## Typography

- Inter for everything, with optical sizing on, so display sizes get tighter letterforms automatically. Geist Mono for
  code and identifiers.
- Use the scale utilities (`text-title-2`, `text-ui`, …); each sets size, line height, tracking and weight together.
- Tracking tightens with size (−3.5% at 56px) and is close to zero for body.
- Sentence case everywhere, including section labels and buttons. No uppercase eyebrows.
- Numbers that line up (counts, prices, phone numbers, tables) use `tabular-nums`.

## Spacing and radius

- 4px grid. Inside a component 4 to 16; between components 24 to 48; between page sections 56 to 96.
- Radius by role: `rounded-tag` (6, badges, kbd), `rounded-control` (8, buttons, inputs), `rounded-card` (12),
  `rounded-panel` (16, quickstart and feature panels), `rounded-full` (pills, avatars, status dots).
- Nested corners shrink by the padding: a 12px card with 4px padding holds 8px items.

## Motion

- `ease-snappy` (0.23, 1, 0.32, 1) for anything entering, exiting or pressed. `ease-move` only for elements already on
  screen that move or morph. Never ease-in: it makes the interface feel slow right as people watch.
- Durations: press 120ms, hover 120–150, tooltip 150, menu 180, dialog 240. Nothing over 300ms.
- Press: `active:scale-[0.97]`. Popovers and menus grow from their trigger (`origin-*`) starting at scale 0.96, never
  from 0. Modals stay centred.
- Animate `transform` and `opacity` only. Use CSS transitions (interruptible), not keyframes, for state changes.
- Hover effects only where hover exists (`@media (hover: hover)`); taps must never leave things stuck.
- `prefers-reduced-motion`: travel and scale are dropped, fades stay (the `.ds` root enforces this).
- Tooltips: 400ms delay on the first, then 0ms while moving between neighbours.

## Feel

- **Coyote time**: keep things working a moment past the edge. Menus close 150ms after the pointer leaves; a
  reversible action shows a toast with Undo for 5 seconds; search forgives typos.
- **Hitstop**: hold the moment of success. "Copied" stays 1.4s; a sent message settles before the list reorders.
- **Impact frame**: break the pattern once for what matters most: the first number connected, the first message
  delivered. Once per account. Never for routine success.
- **Perceived latency**: show progress in the shape of what's coming. Skeletons that match the layout, named steps for
  Meta's signup, optimistic rows. A bare spinner is the last resort.

## Components (`components/ds`)

| Component | Use | Don't |
|---|---|---|
| `Button` primary | The main action; one per view | Two primaries side by side |
| `Button` secondary | Beside primary, or alone when nothing dominates | |
| `Button` brand | The one conversion action on a marketing page | Console, docs |
| `Button` ghost | Toolbars, rows, the theme toggle | Main actions |
| `Button` danger | Inside the confirm for something irreversible | Reversible actions (use Undo) |
| `Input` | 32px, label above, hint/error below | Placeholder as the label |
| `Segmented` | 2–4 options that change the view in place | Navigation between pages |
| `Kbd` | Shortcuts in menus, tooltips, docs | |
| `StatusBadge` | A dot and one word; `pill` when it must stand out | Colour without a word |
| `Badge` | Neutral labels: scope, topic, plan; `mono` for identifiers | Status |
| `CodeBlock` | Code with language tabs, copy and line numbers | Screenshots of code |
| `SideNav` / `TopTabs` / `Toc` / `Crumbs` | Navigation; current = ink on surface-3 | Coloured active states |
| Toast (`sonner`) | One line, bottom right, with Undo when reversible | Errors that need a decision |

## Cards

Every card is the same surface: `rounded-card`, `border-line`, `bg-surface`, no shadow. Pick by the job:

| Card | Job |
|---|---|
| `LinkCard` | Send people somewhere (docs home, index pages). Icon area, hairline, title, one line |
| `QuickstartCard` | Get started: pitch and two buttons beside the code, on a `surface-2` panel |
| `ActionCard` | One offer with its button on the right |
| `PathCard` | Choose between two or three ways in |
| `FeatureCard` | Explain one capability, optionally with a small visual |
| `StatCard` | One headline number |
| `RowCard` | A record in a short list (numbers, webhooks, keys); the whole row is the link |
| `LiveCard` | Something running now, with its steps |
| `EmptyCard` | Nothing yet: what this is for and the one action that fills it |
| `Callout` | An aside in prose: note, tip, warning |
| `PricingCard` | A plan; `featured` once per table |
| `TimelineRow` | A dated entry: changelog, incident, event |

Tables are for many rows of the same shape (logs, messages, deliveries). A workspace's few numbers are cards.

## Magic UI: where each effect is allowed

| Effect | Only for | Never |
|---|---|---|
| Magic card (cursor light) | `LinkCard glow` on the docs home and marketing | Console, lists |
| Border beam | `LiveCard`: something running right now; one per screen | Decoration, finished things |
| Shine border | The featured plan; once per pricing table | Anything else |
| Number ticker | Headline numbers, counted once on view | Tables, numbers that update live |
| Animated shiny text | The announcement pill above a hero; one per page | Body text, buttons |
| Dot pattern | Behind a hero or an empty state, masked, `line-strong` at most | Behind text people read |
| Animated beam | Diagrams of real data flow, travelling the way data does | Ornament |
| Marquee | Customer or partner logos, slow, pauses on hover | Content people need to read |

## Surfaces using it

- **/design**: fully on the system (the `.ds` root on `<body>`).
- **Docs** (`/docs`, `/docs/api/*`, `/setup`, `/cookbook/*`): on the system, in `app/(docs)` with `components/docs`.
- **Site, console**: moving over next. Until then they keep their current styles (`lib/site`, `.console`).
  New work uses `components/ds` inside a `.ds` root.
