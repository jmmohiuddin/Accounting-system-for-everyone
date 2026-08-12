# Nimikh Design System

**Status:** Living document — updated in the same commit as any change to
`apps/web/src/components/ui/` or `apps/web/src/components/`. Never allowed to drift from the
actual code.
**Governs:** the web app today; PDF/print output and the future Android app once they exist
(Architecture §0.3, Development Specification "Branding & Visual Identity" and "UI Governance &
Design System Compliance" sections).
**Does not govern:** business rules, data models, or workflows — those live in
[`NIMIKH-FOS-ARCHITECTURE.md`](../NIMIKH-FOS-ARCHITECTURE.md) (locked) and
[`NIMIKH-FOS-DEVELOPMENT-SPECIFICATION.md`](../NIMIKH-FOS-DEVELOPMENT-SPECIFICATION.md).

**The rule this document exists to enforce:** no screen introduces a new color, typeface,
spacing value, icon, or UI pattern on its own. If it isn't here, it doesn't ship — the Design
System is extended first, in the same commit as the component that needs it.

---

## 1. Brand Foundation

The entire visual system is derived from the official Nimikh logo (`/brand`, see
`brand/README.md`) — nothing here is an independently invented palette. Full rule:
Development Specification § "Branding & Visual Identity (Mandatory)."

---

## 2. Color Palette

Two categories only. Do not introduce a third.

### 2.1 Neutral scale (structure, text, surfaces)

Text ink is true neutral (0% saturation) black → white, matching the logo's own ink exactly.
Light-mode surfaces are a soft white/cream — a low-saturation warm hue, never a saturated
"beige" — per the founder's UI/UX cleanup decision (2026-08-11); dark mode stays true neutral.

| Token                            | Light mode        | Dark mode       | Use                                                            |
| -------------------------------- | ----------------- | --------------- | -------------------------------------------------------------- |
| `background`                     | `hsl(30 25% 97%)` | `hsl(0 0% 4%)`  | Page background — soft cream, not pure white                   |
| `foreground`                     | `hsl(0 0% 4%)`    | `hsl(0 0% 98%)` | Primary text                                                   |
| `card`                           | `hsl(30 20% 99%)` | `hsl(0 0% 7%)`  | Card/panel surface — slightly lighter than the page background |
| `primary`                        | `hsl(0 0% 4%)`    | `hsl(0 0% 98%)` | Primary button fill, key ink                                   |
| `secondary` / `muted` / `accent` | `hsl(30 18% 93%)` | `hsl(0 0% 15%)` | Subtle surfaces, hover states                                  |
| `muted-foreground`               | `hsl(0 0% 40%)`   | `hsl(0 0% 60%)` | Secondary text — matches the logo tagline gray exactly         |
| `border` / `input`               | `hsl(30 15% 88%)` | `hsl(0 0% 15%)` | Dividers, input borders                                        |

### 2.2 Brand accent — exactly one

`--brand-accent: 15 68% 52%` (`#D85A30`, the logo's terracotta dot). Tailwind: `brand.accent`.

**Rule:** used sparingly and deliberately — a highlight, a notification dot, a single key CTA on
a page. Never a background wash, never a table row color, never used more than once "loudly" on
the same screen. If a screen feels like it needs a second accent color, it needs restraint, not
a new color.

### 2.3 Semantic state colors (not brand colors — a separate category)

Communicate state, not identity. Standard, recognizable meanings — deliberately _not_ replaced
with brand-accent to preserve the "one accent color" rule above:

| Token                           | Color                                      | Meaning                                                                                 |
| ------------------------------- | ------------------------------------------ | --------------------------------------------------------------------------------------- |
| `destructive`                   | red (`0 84% 60%` light / `0 63% 31%` dark) | Irreversible/dangerous actions, errors                                                  |
| `success` (Badge/Alert variant) | emerald                                    | Completed, reconciled, healthy                                                          |
| `warning` (Badge/Alert variant) | amber                                      | Needs attention, approaching a limit                                                    |
| info (future, if needed)        | a muted blue                               | Neutral informational note — not yet used anywhere; add here first if a screen needs it |

---

## 3. Typography

**Typeface:** Tailwind's default system-ui stack (`ui-sans-serif, system-ui, -apple-system,
"Segoe UI", Roboto, ...`) — deliberately _not_ a custom webfont. This is a private, two-person
internal tool, not a marketing site; a native OS font loads instantly, respects each founder's
own system preferences, and needs no font-loading strategy or licensing decision. (The logo's
own wordmark remains fixed in Helvetica/Arial per `brand/README.md` — that is the mark, not the
UI typeface, and the two are not required to match.)

| Scale      | Size / weight                | Use                                                                                       |
| ---------- | ---------------------------- | ----------------------------------------------------------------------------------------- |
| Display    | `text-3xl` (30px) / semibold | Rare — a number so important it's the point of the screen (e.g. a Financial Health Score) |
| Heading    | `text-2xl` (24px) / semibold | Page titles                                                                               |
| Subheading | `text-lg` (18px) / semibold  | Card titles, section headers                                                              |
| Body       | `text-sm` (14px) / regular   | Default UI text                                                                           |
| Caption    | `text-xs` (12px) / regular   | Metadata, timestamps, helper text                                                         |

**Monetary figures:** always `tabular-nums` (already applied in `StatCard`, `TimelineItem`) so
amounts align vertically in any column or list — a real, specific rule for a financial product,
not a generic nicety.

---

## 4. Icon Rules

**Library:** [`lucide-react`](https://lucide.dev) — the standard companion to shadcn/ui, already
a dependency.

- Default stroke width (2), default size mapped to Tailwind's `h-4 w-4` (16px, inline with text)
  or `h-5 w-5` (20px, standalone/card headers). No other sizes without a documented reason.
- Icons inherit `currentColor` (monochrome) except where a semantic state color is intentional
  (e.g. a destructive trash icon).
- Every icon-only interactive element has an accessible label (`aria-label` or `sr-only` text) —
  see `DialogContent`'s close button for the pattern.
- No emoji as UI icons anywhere in the product surface.

---

## 5. Component Reference

Every component listed here exists in the codebase today — this is not an aspirational list.

### Primitives — `apps/web/src/components/ui/`

| Component      | File                 | Notes                                                                                                                                                                                                                 |
| -------------- | -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Button         | `button.tsx`         | Variants: default, destructive, outline, secondary, ghost, link. Sizes: default, sm, lg, icon.                                                                                                                        |
| Card           | `card.tsx`           | `Card`, `CardHeader`, `CardTitle`, `CardDescription`, `CardContent`, `CardFooter`                                                                                                                                     |
| Input          | `input.tsx`          | Always paired with `Label`                                                                                                                                                                                            |
| Select         | `select.tsx`         | Native `<select>`, styled to match `Input` — deliberately not a Radix combobox, so keyboard/mobile support comes from the browser itself                                                                              |
| Textarea       | `textarea.tsx`       | Matches `Input`'s exact border/focus/disabled treatment; for multi-line fields (e.g. a reversal reason)                                                                                                               |
| Label          | `label.tsx`          | Radix-based, associates via `htmlFor`                                                                                                                                                                                 |
| Table          | `table.tsx`          | `Table`, `TableHeader`, `TableBody`, `TableRow`, `TableHead`, `TableCell`, `TableCaption` — see §7 for the "Data Table" pattern                                                                                       |
| Dialog         | `dialog.tsx`         | Radix-based — the only modal primitive; everything modal is built on this                                                                                                                                             |
| Confirm Dialog | `confirm-dialog.tsx` | Built on `Dialog` — the one confirmation pattern for every Architecture BR-07 gated action                                                                                                                            |
| Badge          | `badge.tsx`          | Variants: default, secondary, destructive, success, warning, outline                                                                                                                                                  |
| Alert          | `alert.tsx`          | Variants: default, destructive, warning                                                                                                                                                                               |
| Skeleton       | `skeleton.tsx`       | The only loading-placeholder shape (§9)                                                                                                                                                                               |
| Toast          | `toast.tsx`          | Radix-based — the only toast/notification primitive. Variants: default, destructive, success (emerald, Badge/Alert's `success` token). Imperative API `use-toast.ts`; rendered once via `toaster.tsx`'s `<Toaster />` |

### Composites — `apps/web/src/components/`

| Component         | File                    | Notes                                                                                                                                   |
| ----------------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| Stat Card         | `stat-card.tsx`         | A single dashboard metric with optional trend — presentational only, no data fetching                                                   |
| Timeline Item     | `timeline-item.tsx`     | One Company Timeline row (Architecture §27) — plain language, signed amount, `tabular-nums`                                             |
| Report Card       | `report-card.tsx`       | One entry in a Reports listing (Architecture §26)                                                                                       |
| Empty State       | `empty-state.tsx`       | The one "nothing here yet" pattern (§8)                                                                                                 |
| Query Boundary    | `query-boundary.tsx`    | Standard loading/error/success wrapper for a TanStack Query result — Skeleton on loading, Alert on error                                |
| Cursor Pagination | `cursor-pagination.tsx` | Previous/Next controls for any cursor-paginated list; the caller keeps the visited-cursor stack (the backend returns only `nextCursor`) |

**Adding a new component:** add it here (with its file path and variant list) in the same commit
that adds the code. A component that exists in the codebase but not in this table is a process
violation, not a shortcut.

---

## 6. Forms

- Every input has a visible `Label`, associated via `htmlFor`/`id` — never a placeholder used as
  the only label.
- Validation errors render inline, under the field, in `destructive` color — never a popup/toast
  for a field-level error.
- Primary form action is a `Button` with `variant="default"`; a destructive form action (e.g. a
  write-off) uses `variant="destructive"` and, per Architecture BR-07-class actions, routes
  through `ConfirmDialog` rather than submitting directly.

## 7. Tables / "Data Table"

Compose the `Table` primitives directly for any list of records (Client Due, Vendor Due,
Subscriptions, Asset Register, etc.). A heavier sortable/paginated grid (e.g. via TanStack
Table) is introduced only once a real screen needs sorting/pagination against real data —
building that abstraction now, with nothing to sort, would be speculative complexity the project
has deliberately avoided at every prior stage (see Development Specification §8 "Deferred /
Backlog Items" for the same discipline applied elsewhere).

## 8. Empty States

Every list/table that can be empty uses `EmptyState` — an icon, a plain-language title, a short
description of what would appear here, and (if there's an obvious next action) a single button.
Never a bare "No data" string, never a blank table with just headers.

## 9. Loading States

`Skeleton`, shaped to match the eventual content's layout (a `StatCard`-shaped skeleton where a
`StatCard` will appear, a table-row-shaped skeleton for a loading table) — never a bare spinner
covering the whole screen, and never a layout that jumps once real content arrives.

## 10. Modals

Every modal is `Dialog` (or `ConfirmDialog` for the confirm/cancel case) — no screen builds its
own overlay. A modal has a `DialogTitle` and, where the action isn't self-explanatory, a
`DialogDescription`. Destructive confirmations always show what will happen in plain language
(Architecture's own principle: no accounting jargon), not just "Are you sure?".

## 11. PDF Design (principles — implementation is Phase 5, Development Specification §4)

When the accountant export pack and report PDFs are built:

- Header uses `logo-light.svg`/`.png` from `/brand` (PDFs are printed on white paper — always
  the light variant, never the dark).
- Same neutral ink/gray scale as the web app; the brand-accent color may appear once, small,
  near the logo — never as a body-text or table-row color (printers vary, and restraint here
  matters even more than on screen).
- Every monetary column is right-aligned with `tabular-nums`-equivalent (a monospaced or
  fixed-width numeral treatment in the PDF library used).
- Footer: page number, generation timestamp (server time per Architecture AT-07), and a note
  that the document is confidential/founders-only.

## 12. Print Design (principles)

- Never rely on color alone to convey meaning (e.g. an overdue amount must also say "Overdue,"
  not just render in red) — a black-and-white printed copy must remain fully legible.
- Print stylesheets suppress interactive chrome (buttons, nav, widget drag-handles) and expand
  to full page width.

## 13. Dark Mode Rules

- Toggled via the `.dark` class (already wired, `tailwind.config.cjs` `darkMode: ['class']`) —
  every color token has both a light and dark value (§2.1); there is no component-level "dark
  mode CSS," only the shared tokens.
- `--brand-accent` is identical in both modes (`#D85A30` reads correctly against both a white and
  a near-black background — verified by eye against the actual logo files, which ship in both
  light and dark variants for exactly this reason).
- Every new component must be visually checked in both modes before it's considered done.

## 14. Mobile Rules

- Tailwind's default breakpoints (`sm` 640px / `md` 768px / `lg` 1024px / `xl` 1280px) — no
  custom breakpoints without a documented reason.
- Minimum touch target: 44×44px (Apple HIG standard) for any interactive element on a touch
  surface.
- No hover-only interactions — every action reachable on hover must also be reachable via a tap
  (relevant now for the web app's responsive/mobile view, and directly for the future Android
  app which has no hover state at all).
- Mobile-first for capture flows (Architecture UX-09) — receipt photo capture and quick expense
  entry are designed for a phone screen first, then scaled up, not the reverse.

---

## Change Log

| Date       | Change                                                                                                                                                                                                                                                                   |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 2026-07-16 | Initial version. Brand-derived color palette, system-ui typography, lucide-react icon rules, and the first 14 components (10 primitives + 4 composites) documented against the actual codebase.                                                                          |
| 2026-07-18 | Phase 1E Frontend Foundation: added Toast (primitive) and Query Boundary (composite) — 11 primitives + 5 composites.                                                                                                                                                     |
| 2026-07-18 | Journal Workspace (Phase 2 Module 2): added Select and Textarea (primitives) and Cursor Pagination (composite) — 13 primitives + 6 composites.                                                                                                                           |
| 2026-08-11 | UI/UX cleanup pass (founder decision): light-mode surface tokens (`background`/`card`/`popover`/`secondary`/`muted`/`accent`/`border`/`input`) warmed from true-neutral white/gray to a soft white/cream scale. Text ink, dark mode, and the brand accent are unchanged. |
