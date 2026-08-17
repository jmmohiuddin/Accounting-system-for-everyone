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

| Component                 | File                                    | Notes                                                                                                                                                                                                                                                                                 |
| ------------------------- | --------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Stat Card                 | `stat-card.tsx`                         | A single dashboard metric with optional trend — presentational only, no data fetching                                                                                                                                                                                                 |
| Timeline Item             | `timeline-item.tsx`                     | One Company Timeline row (Architecture §27) — plain language, signed amount, `tabular-nums`                                                                                                                                                                                           |
| Report Card               | `report-card.tsx`                       | One entry in a Reports listing (Architecture §26)                                                                                                                                                                                                                                     |
| Empty State               | `empty-state.tsx`                       | The one "nothing here yet" pattern (§8)                                                                                                                                                                                                                                               |
| Query Boundary            | `query-boundary.tsx`                    | Standard loading/error/success wrapper for a TanStack Query result — Skeleton on loading, Alert on error                                                                                                                                                                              |
| Cursor Pagination         | `cursor-pagination.tsx`                 | Previous/Next controls for any cursor-paginated list; the caller keeps the visited-cursor stack (the backend returns only `nextCursor`)                                                                                                                                               |
| Explained Sentence        | `explained-sentence.tsx`                | One backend-written sentence with its figure dropped into the `{amount}` slot the API leaves for it — the figure always carries `tabular-nums` (§3). Formats only; never composes wording or arithmetic                                                                               |
| Entry Confirmation        | `journal/entry-confirmation.tsx`        | The plain-language confirmation shown after a posting (FR-32/FR-33/FR-182). Headline, resulting balances, an "Explain this" disclosure over the line-by-line sentences, and one clearly-named link to the accountant view. Reads everything from the API; composes no copy of its own |
| Entry Confirmation Dialog | `journal/entry-confirmation-dialog.tsx` | `Entry Confirmation` in a `Dialog`, for register flows that post without navigating (Office Expense, Add Money, Record Receipt)                                                                                                                                                       |

**Adding a new component:** add it here (with its file path and variant list) in the same commit
that adds the code. A component that exists in the codebase but not in this table is a process
violation, not a shortcut.

**Disclosure (show/hide detail in place).** Introduced by `Entry Confirmation`'s "Explain this".
There is no Radix `Collapsible` in this system and none is being added for one toggle, so a
disclosure is a `<button>` carrying `aria-expanded` and `aria-controls`, plus a region whose `id`
matches and which uses the `hidden` attribute — not conditional rendering, so assistive tech and
tests both see one stable region. The trigger meets the 44px touch target (§14) and its chevron is
`aria-hidden`. Any future disclosure uses this same shape rather than inventing a second one.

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

<!-- ═══ BEGIN: Mode System (Document 8 §2, §13) — owned by the mode-system change; append below this block, not inside it ═══ -->

## 15. The Simple / Accounting Mode System

Document 8 §2 calls this "the single most important interaction decision in the
product, and the one most likely to be got wrong." It introduces no color, no
typeface, no spacing value, no icon and no pattern that is not already in this
document (G-01) — it decides **which words and which destinations exist**, and
nothing else.

### 15.1 What mode is, and is not

|                        | Simple Business Mode                                | Accounting Mode               |
| ---------------------- | --------------------------------------------------- | ----------------------------- |
| Reader                 | The owner                                           | The bookkeeper or accountant  |
| Ledger surfaces        | Hidden                                              | Full                          |
| Vocabulary             | Doc 8 §13.2 Simple column                           | Doc 8 §13.2 Accounting column |
| Debit / credit / codes | Never visible, including in errors and empty states | Visible                       |

**Simple is the default, and staying there permanently is a success** (§2.3) —
not an onboarding stage anyone graduates out of.

The rules, and where each one lives in code:

| #    | Rule                                                                                                                                            | Enforced by                                           |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| M-01 | Per-**user** preference _within a business_, never per-business. A bookkeeper and an owner can be in the same books in different modes at once. | `modeStorageKey(businessId, userId)`                  |
| M-02 | Presentation only — never changes data, permissions, or which records exist.                                                                    | `ModeContextValue` has four keys and no data          |
| M-03 | Every figure in Simple mode is reachable in Accounting mode and vice versa.                                                                     | `src/mode/navigation.test.ts`                         |
| M-05 | Switching mode preserves the current screen. One route per screen, both modes.                                                                  | `src/components/app-shell.test.tsx`                   |
| M-06 | Persists per device and per business.                                                                                                           | `localStorage`, key `nfos.mode:<businessId>:<userId>` |
| M-07 | **Permissions are independent of mode.** A Viewer in Accounting mode still cannot post.                                                         | `src/mode/mode-context.test.tsx`                      |

### 15.2 New components

| Component   | File                       | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| ----------- | -------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mode Switch | `src/mode/mode-switch.tsx` | Header, always visible, two states, no third (DD-02, Doc 8 §6.3). `role="radiogroup"` with two `role="radio"` options — **not** two toggle buttons; the options are exclusive and assistive tech should say so. Roving tabindex (one Tab stop; ←/→/↑/↓/Home/End within), 44×44px targets (§14), selection by click or key and never by hover. States: `default` · `hover` · `focus-visible` · `active` (checked). No disabled/loading/error/empty state — a presentation preference is always available. |
| Term        | `src/mode/term.tsx`        | Renders one §13.2 dictionary concept in the active mode as `<span data-term="conceptKey">`. Presentational; no interactive states of its own. `data-term` is the learning layer's anchor (V-02) and deliberately does **not** carry the other mode's wording, because that would put banned vocabulary into the Simple-mode DOM.                                                                                                                                                                         |

Supporting modules, not components: `mode-context.tsx` (state and persistence),
`terminology.ts` (the §13.2 dictionary as data, plus `term()` / `termInfo()`),
`use-term.ts` (`useTerm()`), `navigation.ts` (the mode-aware sidebar model),
`tier1-terms.ts` (the V-01 matcher and DOM walker), `app-mode-provider.tsx`
(the one place mode meets the session).

### 15.3 Terminology — the two tiers

**Tier 1 — hard-banned in Simple mode, no exceptions.** Fourteen terms: debit ·
credit · journal · journal entry · ledger · general ledger · trial balance ·
account code or number · posting · T-account · normal balance · contra ·
accrual · double-entry. They may not appear anywhere in Simple mode — including
error messages, empty states, tooltips, notifications, navigation labels and PDF
exports (V-01).

**Tier 2 — preferred wording.** Everything else in the dictionary. Use the
Simple term by default; where the standard term is genuinely clearer, use it. A
user who reads "gross profit" has not been harmed, and an awkward paraphrase is
worse than the plain word. **Do not mechanically string-replace the
dictionary** — `useTerm()` is for concepts, not for sentences.

Three rules that are easy to get wrong:

- **V-01a — navigation is part of the interface.** A sidebar reading
  "Chart of accounts · Journal · General ledger · Trial balance" breaks V-01 on
  every screen at once. The sidebar is built from `buildNavGroups(mode)`.
- **V-01b — absent, not dimmed.** Content that must not appear in a mode is
  removed from the DOM. Reduced opacity, `visibility: hidden` and `sr-only` all
  leave the words where they are still selected, copied, printed and read aloud
  — hiding them from exactly the users who could have ignored them, and leaving
  them for the ones who cannot.
- **V-02 — the Accounting term stays available.** Hiding the vocabulary
  entirely would stop the user ever learning it. `Term` exposes `data-term`, and
  `useTerm().info(key)` returns both wordings for the learning layer to use on tap.

### 15.4 Navigation labels by mode

| Route                | Simple mode          | Accounting mode   |
| -------------------- | -------------------- | ----------------- |
| _(group heading)_    | Money                | Ledger            |
| `/journal`           | _absent_             | Journal           |
| `/chart-of-accounts` | _absent_             | Chart of Accounts |
| `/audit-trail`       | _absent_             | Audit Trail       |
| `/money-accounts`    | Where you keep money | Money locations   |
| `/reconciliation`    | Bank matching        | Reconciliation    |
| `/assets`            | Equipment            | Assets            |

Everything else is identical in both modes, deliberately: a label with no §13.2
row and no Tier 1 term is left alone.

The three absent destinations are absent from the **navigation**, not from the
product. The routes stay mounted (M-05) and the same records are reachable in
Simple mode: journal entries and audit events via Timeline, which is the same
feed in plain language, and account balances via Reports.

### 15.5 The regression guard

`src/mode/simple-mode-vocabulary.test.tsx` mounts every screen the Simple-mode
navigation offers and walks the rendered DOM for Tier 1 terms — in visible text
and in the attributes a screen reader speaks (`aria-label`, `alt`, `title`,
`placeholder`, …). Ids, class names and `href`s are not scanned: a route is not
interface copy, and M-05 requires both modes to share one route per screen.

A destination added to `buildNavGroups()` and not added to that test fails its
coverage assertion, so the guard cannot quietly stop covering the product.
Doc 8 §13.3 calls V-01 "the most frequently violated rule in products of this
kind" — which is why it is checked by a machine rather than by a checklist.

### 15.6 Definition of done, extended

Add to any screen's checklist: **checked in both modes; no Tier 1 term anywhere
in Simple mode; and nothing merely dimmed that should be absent.**

Known debt, recorded rather than hidden: several dialogs reachable from
Simple-mode screens (create subscription, create budget, dispose asset, record
vendor payment) still carry Tier 1 wording in their copy. They are not in the
DOM until opened, so the guard does not yet see them; opening each dialog in
the guard is the next step.

<!-- ═══ END: Mode System ═══ -->

---

<!-- ═══ BEGIN: Statement Table & the financial statements ═══
     Added with apps/web/src/components/statements/** and the four
     statement pages. Self-contained; append new sections AFTER this block.
     ═══════════════════════════════════════════════════════════════ -->

## 16. Statement Table and the financial statements

The rendering shared by the Balance Sheet, the Income Statement, the Statement of Retained
Earnings and the Trial Balance. Specified in Document 8 §6.3 / §7.1 / §7.2; this section records
what was built.

### 16.1 Components — `apps/web/src/components/statements/`

| Component               | File                        | Notes                                                                                                                                                                                                               |
| ----------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Statement Table         | `statement-table.tsx`       | The shared statement rendering. Real `<table>` semantics, sections, indentation, subtotal rules, double-underline totals, comparative + change columns, drill-through on every figure. Two column modes — see §16.3 |
| Statement Page Header   | `statement-chrome.tsx`      | Title, basis and period/as-at (INV-18 — on every statement, always), print-only logo (P-02), actions slot                                                                                                           |
| Statement Footer        | `statement-chrome.tsx`      | Generation timestamp with timezone (P-03) and the confidentiality line                                                                                                                                              |
| Statement Assertion     | `statement-chrome.tsx`      | A cross-statement equality stated **in words** — `৳ 21,15,465.00 = ৳ 7,73,367.00 + ৳ 13,42,098.00`, the same sentence in prose, then the backend's verdict                                                          |
| Statement Tie-Out       | `statement-chrome.tsx`      | `Statement Assertion` driven straight from a `StatementTieOutDto`                                                                                                                                                   |
| Statement Note          | `statement-chrome.tsx`      | One backend-written note rendered verbatim — `cogsNote`, `incomeTaxNote`, the loan-split limitation, the trial-balance limitations                                                                                  |
| Statement Mode Provider | `statement-mode.tsx`        | The Simple ↔ Accounting seam for statements; defaults to Simple                                                                                                                                                     |
| Statement Mode Bridge   | `statement-mode-bridge.tsx` | The **only** file here that imports `@/mode`. Adapts the app's mode into the seam above                                                                                                                             |

Screens: `balance-sheet-page.tsx`, `income-statement-page.tsx`, `retained-earnings-page.tsx`,
`trial-balance-report-page.tsx` — at `/reports/balance-sheet`, `/reports/income-statement`,
`/reports/retained-earnings`, `/reports/trial-balance`.

### 16.2 Why this is not the `Table` primitive

§7's "Data Table" pattern — compose `Table` primitives — still governs every **list of records**.
A financial statement is not one. It needs section fills, a frozen first column, subtotal and
double-underline rules, and specifically **no zebra striping and no hover fill**, both of which
`TableRow` supplies by default and both of which fight the section shading a statement needs
(T-03). Statement Table is therefore its own `<table>`, and it is the only sanctioned exception.

### 16.3 The Statement Table API

```tsx
<StatementTable
  caption="Balance Sheet as at 30 Sep 2026" // A-06; sr-only on screen, visible in print
  summary="Sections, then lines, then totals…" // A-06; read aloud with the caption
  rowHeaderLabel="" // header of the frozen first column
  amountLabel="30 Sep 2026" // FIGURE MODE: the current period
  comparativeLabel="30 Jun 2026" // null ⇒ no comparative AND no change column
  varianceLabel="Change" // §7.2: the change column is always last
  extraLabel={null} // optional right-aligned non-money column
  rows={rows}
  minWidthClassName="min-w-[720px]" // R-01
  maxHeightClassName="max-h-[70vh]" // T-08
/>
```

A row is one of four kinds:

| `kind`     | Renders                                                          |
| ---------- | ---------------------------------------------------------------- |
| `section`  | Full-width `<th scope="colgroup">`, `--muted` fill, bold (T-05)  |
| `line`     | `<th scope="row">` label + figure cells, bottom rule only (T-03) |
| `subtotal` | As `line`, plus a 1.5px rule above and bold (T-04)               |
| `total`    | As `subtotal`, plus the **double rule below** (T-04)             |

```ts
interface StatementRow {
  key: string;
  kind: 'section' | 'line' | 'subtotal' | 'total';
  label: string;
  note?: ReactNode; // "· goes to the Balance Sheet", an "Abnormal" badge
  accountCode?: string | null; // rendered in Accounting mode only (§2.1)
  indent?: boolean; // T-06 — a component of the line above
  figure?: StatementFigureDto | null; // FIGURE MODE
  moneyValues?: readonly string[]; // PLAIN MODE, one per money column
  extra?: string | null;
  drillTo?: string | null; // D3 / FR-158 / T-07
}
```

**Two column modes.** _Figure mode_ (`amountLabel`) is the three primary statements: one
`StatementFigureDto` per row supplies the current period, the comparative and the variance, and
the table lays out up to three columns from it. _Plain mode_ (`moneyColumnLabels`) is the Trial
Balance, whose Debit and Credit columns are magnitudes the API ships as bare `MoneyString`s with
no `display` beside them; those go through `formatMoney`.

### 16.4 Numbers: where formatting is decided

**The backend decides the convention; the client only typesets it.** Every statement figure
arrives twice — `value` (plain, signed, `"-50000.00"`) and `display` (the parentheses convention
already applied, `"(50000.00)"`). Nothing in `components/statements/` inspects a minus sign or
compares a figure to zero.

What the client adds is the currency symbol (N-05) and Bangladeshi lakh/crore grouping (N-04),
neither of which the API applies: `presentStatementFigure('(50000.00)') → '(৳ 50,000.00)'`, via
`groupDigitsBD` from `src/lib/format-money.ts`. That is the app's one grouping implementation, so
a statement figure and a `formatMoney` figure elsewhere are typeset identically. **No second
formatter exists and none may be added.**

| Rule      | Applied as                                                                                                                                                                          |
| --------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| N-01      | `tabular-nums` on every money cell                                                                                                                                                  |
| N-02      | every money cell `text-right`, headers included                                                                                                                                     |
| N-03      | parentheses come from the API's `display`, never re-derived                                                                                                                         |
| **N-03a** | the change column alone uses `formatSignedMoney(figure.variance)` — `+৳ 82,500.00` / `-৳ 1,33,933.00`. A bracketed change would read as a negative _balance_ rather than a decrease |
| N-06      | `formatPercent` — one decimal                                                                                                                                                       |
| N-07      | a null comparative or variance renders `NOT_MEANINGFUL`, never `0`, `∞`, `—` or blank                                                                                               |
| C-01      | **profit is not green and loss is not red.** No cell class varies by sign; a test asserts the two class strings are identical                                                       |

### 16.5 The double rule and the indent

The **double rule** (T-04) is `border-b-4 border-b-foreground [border-bottom-style:double]`.
Tailwind has no per-side border-style utility, so the style is an arbitrary property; 4px is the
smallest width at which a double border renders as two visible lines. It survives the print ink
override through the semantic class `.statement-rule-total` (§16.7) — a grand total without its
double underline has lost the thing that tells an accountant the figure is final.

The **22px indent** (T-06) is `pl-[calc(0.5rem+22px)]` on the row's `<th>`: 22px past the cell's
own 8px padding, so the offset is the specified 22px rather than 22px in total. It marks a
component of the line above — accumulated depreciation under cost, returns and discounts under
sales.

Semantic classes `.statement-surface`, `.statement-page`, `.statement-block`, `.statement-scroll`,
`.statement-table`, `.statement-caption`, `.statement-section-cell`, `.statement-row-*` and
`.statement-rule-*` exist **only** as print and test hooks. They carry no screen styling; screen
styling is Tailwind utilities as everywhere else.

### 16.6 Accessibility (A-06)

Real `<table>` semantics throughout: a `<caption>` carrying the statement's name and a
plain-language structural summary (`sr-only` on screen, visible in print), `<th scope="col">` on
every column header, `<th scope="row">` on every line label, `<th scope="colgroup">` on a section
heading. Every figure cell with a `drillTo` is a `<Link>` — focusable, Enter-activated, underline
on hover, visible focus ring — so T-07's drill-through is keyboard-reachable rather than a
mouse-only affordance.

### 16.7 Print — a media query, never a second design (P-01)

`statement-print.css`, imported by `statement-table.tsx`, scoped to `.statement-surface`. It
re-lays out nothing. It:

- forces black-on-white, so a dark-mode statement does not print grey on grey;
- turns T-05's section fill into a rule rather than a full-width toner wash;
- releases the sticky header and the horizontal scroll — screen affordances, meaningless on paper;
- sets `thead { display: table-header-group }` so headers repeat on every page (P-06);
- sets `break-inside: avoid` on every row and `break-before: avoid` on subtotal and total rows, so
  a section total never orphans from its section (P-06);
- restores the subtotal and double-total rules explicitly, after the ink override;
- drops drill-through underlines, which on paper read as emphasis a figure has not earned;
- reveals the `<caption>`, so a printed page separated from its file is still labelled.

**P-05 holds by construction:** nothing on these screens is carried by colour. Balanced /
not-balanced is a `Badge` **and** the backend's verdict sentence; an abnormal balance is the word
"Abnormal" **and** its explanation; a failed equation is the sentence "DOES NOT BALANCE…".

### 16.8 Responsive — the frozen first column (R-01)

A financial table on a phone **scrolls horizontally with a frozen first column**. It is never
truncated with an ellipsis and never silently drops a column: a figure the user cannot see is
worse than a figure they must scroll to.

- The scroll region is `overflow-x-auto`; the table carries a `min-w-[…]` floor sized to the
  column count, so it scrolls rather than compressing.
- The first column — the row's `<th>` and the header's first `<th>` — is `sticky left-0` with an
  opaque `bg-card`, so a scrolled figure never shows through the label beside it.
- The scroll region also carries `max-h-[70vh]`. This is **load-bearing, not decoration**:
  `overflow-x: auto` computes `overflow-y` to `auto` as well, which makes the region the scroll
  container, and a container of unbounded height never scrolls vertically — so T-08's
  `sticky top-0` header would never engage without it. Print resets both.

### 16.9 The mode seam (§2.1, D4, M-02, RS-08)

`statement-mode.tsx` defines the narrowest interface the statements need and **imports nothing
from `src/mode/**`**: `{ mode, labelFor(concept, fallback), showAccountCodes }`, defaulting to
Simple. The whole statement layer therefore renders and tests with no mode system present.
`statement-mode-bridge.tsx` is the single adapter that plugs the real one in, and each statement
page wraps its own body in it.

**Only vocabulary crosses this seam.** Both modes render the same API response through the same
component, so the figures are identical by construction — a mode that could change an amount
would be a lie rather than a simplification. Account codes are the one structural difference, and
V-01b is honoured: in Simple mode the code is **absent from the DOM**, not dimmed.

`ACCOUNTING_ONLY_STATEMENT_ROUTES` exports `/reports/trial-balance`. "Trial balance", "debit" and
"credit" are all Tier 1 terms and a trial balance without its two columns is not one, so §2.1's
answer is to hide the surface from Simple mode rather than paraphrase it: the page renders in
Accounting vocabulary unconditionally, and navigation is responsible for not linking to it.

### 16.10 Dates (§7.3)

`17 Sep 2026` in tables, `17 September 2026` in headers and prose, and never relative time for
anything with accounting significance. **All statement dates are formatted in UTC**, deliberately:
the API builds an as-at date as the end of a UTC day (`2026-09-30T23:59:59.999Z`), and rendered in
any timezone ahead of UTC that instant falls on 1 October. A Balance Sheet headed with the wrong
date is a misstatement, not a cosmetic bug.

### 16.11 States shipped (§6.4)

`loading` — a content-shaped `Skeleton` per statement · `error` — `QueryBoundary` · `empty` —
`EmptyState` on the Trial Balance, distinguishing "no activity yet" from "no rows match these
filters" · `hover` / `focus-visible` on every drill-through link · `read-only` is the default and
only posture; these screens write nothing.

<!-- ═══ END: Statement Table & the financial statements ═══ -->

---

## Change Log

| Date       | Change                                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 2026-07-16 | Initial version. Brand-derived color palette, system-ui typography, lucide-react icon rules, and the first 14 components (10 primitives + 4 composites) documented against the actual codebase.                                                                                                                                                                                                                               |
| 2026-07-18 | Phase 1E Frontend Foundation: added Toast (primitive) and Query Boundary (composite) — 11 primitives + 5 composites.                                                                                                                                                                                                                                                                                                          |
| 2026-07-18 | Journal Workspace (Phase 2 Module 2): added Select and Textarea (primitives) and Cursor Pagination (composite) — 13 primitives + 6 composites.                                                                                                                                                                                                                                                                                |
| 2026-08-11 | UI/UX cleanup pass (founder decision): light-mode surface tokens (`background`/`card`/`popover`/`secondary`/`muted`/`accent`/`border`/`input`) warmed from true-neutral white/gray to a soft white/cream scale. Text ink, dark mode, and the brand accent are unchanged.                                                                                                                                                      |
| 2026-08-17 | Plain-language confirmation layer (FR-32/FR-33/FR-182, audit AUD-32): added Explained Sentence, Entry Confirmation and Entry Confirmation Dialog (composites) and documented the Disclosure pattern in §5 — 13 primitives + 9 composites.                                                                                                                                                                                     |
| 2026-08-17 | Simple / Accounting mode system (Document 8 §2, §13, DD-02): added §15, the Mode Switch and Term components, the §13.2 terminology dictionary in code, and the V-01 Tier 1 regression guard — 13 primitives + 9 composites + 2 mode components.                                                                                                                                                                               |
| 2026-08-17 | Financial statements (M16, FR-150…FR-158, Document 8 §6.3/§7.1/§7.2/§9/§15): added §16 and the `components/statements/` set — Statement Table, Statement Page Header, Statement Footer, Statement Assertion, Statement Tie-Out, Statement Note, and the Statement Mode Provider/Bridge seam — plus the four statement screens (Balance Sheet, Income Statement, Statement of Retained Earnings, and a rebuilt Trial Balance). |
| 2026-08-17 | The learning layer (M19, FR-180…FR-186, Document 8 §6.3/§14, audit AUD-30): added the `Popover` primitive and the `components/learning/` set — Term Tooltip, First-Run Explanation, How to read this, the Glossary page and route, and the `LearningProvider` / `LearningModeBridge` seam onto the mode system. `HowToReadThis` wired into all five report screens.                                                           |

---

<!-- BEGIN SECTION: Document 8 §6.3 control & data primitives (added 2026-08-17) -->

# Appendix — Document 8 §6.3 control & data primitives

**Added:** 2026-08-17. **Scope of this section:** eight new primitives required by
[`08-UI-UX-SPECIFICATION.md`](../08-UI-UX-SPECIFICATION.md) §6.3, plus three supporting files they
share. Everything above this line is unchanged; this section only adds. Per G-02 it lands in the
same commit as the code it describes.

Nothing here introduces a new colour, typeface, spacing value, icon or pattern (G-01). Every class
string is composed from the tokens already defined in §2, the type scale in §3, the icon rules in
§4, and Document 8 §5's spacing steps and §10's motion durations.

## A.1 Supporting files (not components)

| File                     | What it is                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ui/component-state.ts`  | The shared class strings for the §6.4 state checklist — `focusRing`, `microFeedback` (100ms ease-out), `stateChange` (180ms ease-out), `overlayMotion` (200ms in / 140ms out), `disabledControl`, `touchTarget` (44px, A-04), `containerQueryRoot`. Also `ControlStateProps` (`disabled` / `readOnly` / `loading` / `error`) and `resolveInteractivity()`. Its file header carries the read-only-vs-disabled table below.                            |
| `ui/control-message.tsx` | `ControlMessage` — the inline message under a control. Tones: `error` (destructive, `role="alert"`), `readOnly`, `hint`. Always renders a leading WORD beside its icon, because an icon never carries meaning alone in a financial context (§4, Doc 8 §17/A-03/D6). Errors are never a toast.                                                                                                                                                        |
| `ui/empty-note.tsx`      | `EmptyNote` — the **compact layout variant** of the one empty-state pattern (§8). Same four required parts as `EmptyState` (icon, plain-language title, description of what will appear here, at most one action), laid out on one line instead of a 64px centred block, for controls too small to justify the block. This is a layout of the existing pattern, not a second pattern; there is deliberately no way to render it as a bare "No data". |

## A.2 The read-only / disabled distinction — the rule this section exists to protect

Document 8 §6.4: _"Read-only is not the same as disabled. A Viewer sees read-only content —
legible, full contrast, no interaction affordance. A disabled control is dimmed and signals 'not
right now'. Confusing them makes a Viewer feel broken rather than scoped."_

Concretely, everywhere in this codebase:

|         | `disabled`                            | `readOnly`                                               |
| ------- | ------------------------------------- | -------------------------------------------------------- |
| Opacity | `opacity-50` — dimmed                 | none — **full contrast**                                 |
| Element | still a control (`<button disabled>`) | **not a control at all** — the value renders as content  |
| ARIA    | `aria-disabled` / native `disabled`   | `aria-readonly` on the container                         |
| Focus   | out of the tab order                  | the _value_ stays reachable where it carries information |
| Meaning | "you could do this, but not now"      | "this is what it is; changing it is not yours to do"     |

A component that collapses the two into one `inert` flag has already lost the distinction. Each
primitive below states how it renders each. Every one has a test asserting both.

## A.3 New primitives — `apps/web/src/components/ui/`

| Component             | File                    | API                                                                                                                                                                                                                         | `readOnly`                                                                                                                      | `disabled`                                                                                      |
| --------------------- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| **Segmented Control** | `segmented-control.tsx` | `<SegmentedControl label options value onValueChange showLabel? {…ControlStateProps} />`; `SegmentedControlOption { value, label, icon?, disabled? }`                                                                       | `aria-readonly` on the group, selected pill at full contrast, selected option stays focusable, arrows and clicks change nothing | `aria-disabled`, whole group dimmed, every radio natively `disabled`                            |
| **Tabs**              | `tabs.tsx`              | `<Tabs label items value onValueChange disabled? loading? error?>` + `<TabPanel value>`; `TabItem { value, label, icon?, hint?, disabled?, disabledReason? }`                                                               | **not applicable** — see A.5                                                                                                    | per-tab `disabled` with a rendered `disabledReason`; `disabled` on the strip dims the whole row |
| **Filter Chips**      | `filter-chips.tsx`      | `<FilterChips label chips value onValueChange exclusiveValue? {…ControlStateProps} />`; `FilterChip { value, label, count?, icon?, disabled?, disabledReason? }`                                                            | chips render as `<span>`, not buttons; full contrast; applied state carried by a check icon **and** an sr-only word             | `aria-disabled` on the group, dimmed, chips stay `<button disabled>`                            |
| **Checklist**         | `checklist.tsx`         | `<Checklist label steps title? {…ControlStateProps} empty* />`; `ChecklistStep` is a **discriminated union** — `status: 'blocked'` _requires_ `blockedBy`                                                                   | action buttons **absent**, not greyed; every step, status word and blocker still legible                                        | action buttons **present and dimmed** — the step is theirs to do, just not yet                  |
| **Aging Matrix**      | `aging-matrix.tsx`      | `<AgingMatrix caption summary? partyLabel buckets rows columnTotals? grandTotal? onCellSelect? {…ControlStateProps} empty* />`                                                                                              | every figure at full contrast, drill-through buttons removed                                                                    | whole matrix dimmed                                                                             |
| **Schedule Table**    | `schedule-table.tsx`    | `<ScheduleTable caption summary? periodLabel columns rows totals? onRowSelect? {…ControlStateProps} empty* />`; `ScheduleRow.status: 'posted' \| 'scheduled'`                                                               | figures at full contrast, row drill-through removed                                                                             | whole table dimmed                                                                              |
| **Capture Dropzone**  | `capture-dropzone.tsx`  | `<CaptureDropzone label description? accept? multiple? files? onFilesSelected onRemove? disabledReason? {…ControlStateProps} />`                                                                                            | capture surface **absent**; attached proof still listed and openable; an explicit note when nothing is attached                 | capture surface **present and dimmed**, with `disabledReason` rendered                          |
| **Command Palette**   | `command-palette.tsx`   | `<CommandPalette open onOpenChange items onSelect placeholder? query? onQueryChange? registerShortcut? loading? error? />`; `CommandPaletteItem { id, label, hint?, group?, icon?, keywords?, disabled?, disabledReason? }` | **not applicable** — see A.5                                                                                                    | per-item `disabled`: dimmed, skipped by the arrows, `disabledReason` rendered                   |

### Notes that matter per component

- **Segmented Control is a `radiogroup`, never a row of toggle buttons.** `role="radiogroup"` with
  `role="radio"` children carrying `aria-checked`, one tab stop, arrows select as they move,
  Home/End, disabled options skipped. A screen-reader user hears "Basis, radio group, Accrual,
  selected, 1 of 2" — one question with one answer — not four independent switches. On a statement
  where Accrual vs. Cash changes every figure, that difference is the difference between knowing
  and not knowing what you are reading. **Filter Chips are the deliberate opposite**: independent
  `aria-pressed` toggles in a `role="group"`, several on at once, each its own tab stop. The two
  look alike and mean opposite things, which is exactly why the semantics must differ.
- **Tabs are one row, never nested.** The tablist is `flex-nowrap` with `overflow-x-auto`, so a
  seventh tab scrolls rather than wrapping. Nesting is detected via context and reported with
  `console.error` in development (not thrown — a design-system violation must not take a founder's
  screen down mid-session). For a second axis inside a tab, use a `SegmentedControl` in the panel.
  Panels stay mounted and use the `hidden` attribute, matching the Disclosure rule in §5.
- **Checklist enforces FR-140 in the type system.** A blocked step that cannot name its blocker
  does not compile, and the blocker renders as text in the row ("Waiting on: …") — never a
  tooltip, never an icon. A blocked step is never dimmed: it is the reason the close is unfinished
  and therefore the most important row on the screen.
- **Aging Matrix and Schedule Table** use real `<table>` semantics with `<caption>`, `<th scope>`,
  sticky headers (T-08) and a frozen first column with horizontal scroll (R-01) — never truncated,
  never silently dropping a column. Money right, text left (T-01); row separators only, no zebra
  (T-03); subtotal rule above and `border-double border-b-4` under a grand total (T-04). Amounts
  are the backend's exact fixed-2dp strings passed through `src/lib/format-money.ts`; nothing is
  recomputed and no figure is ever coloured by sign (C-01). A figure that cannot be computed
  renders `not meaningful` (N-07/FR-164). A cell or row with nothing behind it renders as plain
  text rather than as a dimmed button, because a dimmed control promises a drill-through that does
  not exist.
- **Schedule Table separates posted from scheduled three ways at once**, any one of which survives
  alone: a `Badge` reading "Posted"/"Scheduled" (the primary carrier — it prints), a solid vs.
  dashed row rule, and `foreground`/`font-medium` vs. `muted-foreground`/regular ink. Colour alone
  is never the signal (A-03/D6).
- **Capture Dropzone always shows two real 44px buttons** — "Choose a file" (a `<label>` over a
  visually-hidden `<input type="file">`) and "Take a photo" (a second input with
  `capture="environment"`, the phone-first path per §15/UX-09). Drag-and-drop is layered on top and
  is never the only way in (A-05). The camera button is never hidden behind a media query: a
  browser that ignores `capture` falls back to the picker, which is a better failure than an
  invisible primary path.
- **Command Palette is built on Radix Dialog**, per §10's "every modal is Dialog and no screen
  builds its own overlay". It uses `DialogPrimitive.Content` rather than the app's `DialogContent`
  for one reason: `DialogContent`'s fixed top-right close button would sit on the search field.
  Escape, overlay click, focus trap and scroll lock are all still Radix's. Inside, the input is a
  `role="combobox"` owning a `role="listbox"` with `aria-activedescendant` — DOM focus never leaves
  the input. ⌘K / Ctrl-K is registered by the component itself; pass `registerShortcut={false}` to
  own it. **It does not use the Popover primitive** and defines no seam that needs one.

## A.4 Container queries

Document 8 §5 requires container queries rather than viewport media queries for anything that can
appear in more than one context. There is no `@tailwindcss/container-queries` plugin (adding a
dependency to emit two declarations would be weight without benefit); the two idioms are:

- `[container-type:inline-size]` — exported as `containerQueryRoot`.
- `[@container_(min-width:NNrem)]:utility` — Tailwind's arbitrary at-rule variant. Verified to
  compile to `@container (min-width: NNrem) { … }`.

Where they are used, and why each earns one:

| Component        | Query         | What it decides                                                                                                                                          |
| ---------------- | ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Filter Chips     | 30rem         | A single scrolling row in a narrow drawer; a wrapping cloud once the bar has room.                                                                       |
| Checklist        | 34rem         | The step's action sits beside the step when wide, under it when narrow — the same checklist appears full-width on Close and in a narrow onboarding rail. |
| Aging Matrix     | 56rem         | 12px cell padding in a narrow panel, 16px in the report column.                                                                                          |
| Schedule Table   | 40rem / 56rem | Legend stacked vs. inline; cell padding as above.                                                                                                        |
| Capture Dropzone | 26rem         | The two capture buttons stack full-width in a mobile sheet, sit inline in a 560px form column.                                                           |

Note what the container queries deliberately do **not** do: no financial table ever drops or
truncates a column at any width (R-01).

## A.5 Open gaps — Document 8 §21 says these belong in the document, not in a component file

Four decisions could not be resolved from Document 8 plus this design system. They were made the
least-harmful way in code and are recorded here so they can be settled in Document 8 rather than
left as silent component-level precedent.

| #     | Gap                                                                                                                                                                                                                                                           | What was done, pending a decision                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| G8-01 | **No token meets A-09's 3:1 UI-contrast bar for a control boundary.** `border`/`input` (`30 15% 88%`) against `background` (`30 25% 97%`) is roughly 1.2:1, so a Segmented Control track, a chip outline and a card edge are all below the bar as boundaries. | Selected/active states are filled with `primary` ink rather than tinted, which clears 3:1 comfortably in both themes. The _unselected_ boundary remains under-contrast. Document 8 §3.1 needs a `border-strong` token, or an explicit statement that the boundary is decorative and state is carried by fill alone.                                                                                                                                                             |
| G8-02 | **§6.4 lists `read-only` for every component, but it is meaningless for navigation.** Switching a tab or opening a palette is reading, not editing; a Viewer must not be locked out of a sub-view they are entitled to see.                                   | `Tabs` and `CommandPalette` deliberately omit `readOnly` from their props, so a caller cannot set it by accident. What a Viewer may reach in the palette is a property of the caller's `items`, not a mode on the overlay. §6.4 should say that the checklist is "all _applicable_ states" and name navigation as the exception.                                                                                                                                                |
| G8-03 | **§11.3's empty state is specified at one size only**, and a 64px centred block is larger than the 44px control it would replace on a Segmented Control or a chip bar.                                                                                        | Added `EmptyNote` as a compact layout of the same four required parts. §11.3 should sanction the compact layout explicitly, so the next agent does not invent a third.                                                                                                                                                                                                                                                                                                          |
| G8-04 | **§10 has no duration for a per-file upload or a background fetch**, and §11.4 covers page/section loading with skeletons only.                                                                                                                               | Skeletons where the shape is known (Checklist, Aging Matrix, Schedule Table); a `Loader2` spinner with `motion-reduce:animate-none` where it is not (an in-flight segment switch, one uploading file). Upload progress is reported as the word "Uploading…", never as a counting percentage, on the §10 principle that a number scrolling toward its real value is untrustworthy. §11.4 should state whether an in-control busy indicator is sanctioned and what it looks like. |

## A.6 Tests

One spec file per component in `apps/web/src/components/ui/`, 93 tests total. Every file covers
keyboard operation and, where applicable, asserts the read-only and disabled treatments are
_different_ — not merely that both are non-interactive. `segmented-control.test.tsx` proves the
`radiogroup` contract positively (`getByRole('radiogroup')`, `getAllByRole('radio')`) and
negatively (`queryAllByRole('button')` is empty, no `aria-pressed` anywhere), because the failure
mode being guarded against is a row of toggle buttons that looks identical on screen.

<!-- END SECTION: Document 8 §6.3 control & data primitives -->

---

<!-- BEGIN SECTION: The learning layer — Popover, Term Tooltip, First-Run Explanation, How to read this, Glossary (added 2026-08-17) -->

# Appendix — The learning layer (Document 8 §6.3 / §14, PRD M19, audit AUD-30)

**Added:** 2026-08-17. **Scope:** one new primitive (`Popover`), three new composites, one page,
and the content files they read from. Everything above this line is unchanged; this section only
adds, per G-02, in the same commit as the code.

Audit finding AUD-30 was that the product had no in-app education at all: no glossary, no term
explanations, no tooltips, and no `Tooltip` primitive for any of it to be built on. This section is
what closed it.

Nothing here introduces a new colour, typeface, spacing value, icon or pattern (G-01). The state
treatments come from `ui/component-state.ts`; the motion durations are Document 8 §10's; the
disclosure shape is §5's; the empty state is §8's `EmptyState`; every figure passes through
`src/lib/format-money.ts`.

## B.1 Popover — `apps/web/src/components/ui/popover.tsx`

The §6.3 "Tooltip / Popover" primitive. **It is a popover and not a CSS hover tooltip, and that is
the entire point of it.** Rule A-05: no hover-only interaction. A hover tooltip is invisible on a
phone and invisible to a keyboard, which describes exactly the two readers the learning layer
exists to serve.

|               |                                                                                                                                                                                                                                                                                                                                                     |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| API           | `<Popover trigger label children className? triggerClassName? triggerAriaLabel? openOnHover? showCloseButton? inlineHitArea? disabled? open? onOpenChange? />`                                                                                                                                                                                      |
| Trigger       | Always a real `<button type="button">` carrying `aria-expanded`, `aria-controls` and `aria-haspopup="dialog"`. Tap opens it; Enter and Space open it.                                                                                                                                                                                               |
| Panel         | `role="dialog"` with `aria-label={label}`, non-modal — it never traps focus and never blocks the page behind it (§14: never block).                                                                                                                                                                                                                 |
| Dismiss       | Tap outside, Escape (focus returns to the trigger), focus leaving the trigger and panel, an optional in-panel close control, and — with `openOnHover` — the pointer leaving, after a 120ms grace period so the pointer can travel into the panel.                                                                                                   |
| Motion        | `overlayMotion` from `ui/component-state.ts`: 200ms `ease-out` in, 140ms `ease-in` out (§10), `motion-reduce:animate-none`. The panel stays mounted through the exit and unmounts after it.                                                                                                                                                         |
| States (§6.4) | `default` · `hover` · `focus-visible` (shared `focusRing`) · `active` · `disabled` (shared `disabledControl`). `loading` / `error` / `empty` belong to the caller's panel content — the primitive carries no data. `read-only` is **not applicable**: a popover reveals text and edits nothing, so a Viewer gets exactly the popover an Owner gets. |

**Why the native Popover API.** `popover="manual"` plus `showPopover()` puts the panel in the
browser's top layer, so it paints above every ancestor regardless of `overflow: hidden` or a
z-index stack on the way up — with no React portal, and therefore **without moving the panel away
from its trigger in the DOM**. Sequential focus follows DOM order, so Tab goes from trigger
straight into the panel with no focus-management code at all. Light dismiss is implemented here
rather than delegated to `popover="auto"`, so React state and DOM state cannot disagree about
whether the panel is open.

**Positioning, in two layers.** CSS anchor positioning (`anchor-name` / `position-anchor` /
`position-area` with `flip-block, flip-inline` fallbacks) where the engine has it; a measured
`position: fixed` fallback, recomputed on scroll and resize, everywhere else. Neither is required
for the popover to _work_ — an unpositioned panel is still readable, dismissible and
keyboard-reachable, which is the property that makes shipping the progressive version safe.

**Hover is an addition, never the way in.** `openOnHover` adds mouse hover and keyboard focus as
extra openers. Two details make that safe on touch: focus that arrived from a pointer is ignored
(otherwise a tap would open on focus and immediately shut again on click, and a phone user would
tap a word and see nothing), and a popover opened by an explicit click is **pinned** — it stays
until it is explicitly dismissed, while a hover-opened one closes itself when the pointer leaves.

**`inlineHitArea`** grows an inline text trigger's hit area to 44px tall via an `after:h-11`
overlay, because a word inside a sentence cannot be 44px tall without wrecking the line it sits in
(A-04).

**Border.** The panel uses `border-strong`, not `border`: this edge is the whole boundary of a
floating surface and the reader has to find it against the page behind it (A-09 ≥3:1, Document 8
§3.1). `border` remains correct for separators _inside_ the panel.

## B.2 Learning-layer composites — `apps/web/src/components/learning/`

| Component                 | File                                         | Notes                                                                                                                                                                                                                                                                                                                                                                                  |
| ------------------------- | -------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Term Tooltip**          | `term-tooltip.tsx`                           | `<TermTooltip concept variant? children? className? disabled? />`. Tap or hover an accounting term for two sentences plus the reader's own current figure. `variant="inline"` underlines the word with a dashed rule; `variant="icon"` is a 16px `Info` affordance with a real accessible name, for use beside a heading or a figure where underlining the label would read as a link. |
| **First-Run Explanation** | `first-run-explanation.tsx`                  | `<FirstRunExplanation note scopeId? className? />`. One inline `<section>` — never a dialog, never `role="alert"`, never a tour — shown once per reader per business and findable afterwards in the glossary.                                                                                                                                                                          |
| **How to read this**      | `how-to-read-this.tsx`                       | `<HowToReadThis report defaultOpen? className? />`. The §5 Disclosure shape exactly: a `<button>` with `aria-expanded`/`aria-controls` over a region hidden with the `hidden` attribute, not unmounted. Closed by default, `print:hidden` at every call site.                                                                                                                          |
| **Glossary page**         | `pages/glossary-page.tsx`, route `/glossary` | Searchable reference. Deep-linked as `/glossary?term=<conceptKey>` from every tooltip and every first-run panel.                                                                                                                                                                                                                                                                       |

**Content lives in data, not in JSX** — `glossary-content.ts` (43 concepts), `first-run-content.ts`
(5 notes), `report-guidance.ts` (8 reports). One place to review copy, and one place for
`glossary-content.test.ts` to lint it.

**Figures come from the API, never from the client (A6).** `term-figure.ts` maps a concept to one
field of one existing endpoint response and hands it to `src/lib/format-money.ts`. It performs no
arithmetic. Queries are gated on `enabled`, so a page carrying twenty term tooltips issues zero
extra requests until someone opens one, and they reuse the shared `queryKeys` factory so an open
tooltip reads the cache entry the page already filled. A figure that cannot be computed renders
`not meaningful` (N-07/FR-164), never a zero.

## B.3 The three copy rules, enforced in a test

`glossary-content.test.ts` is a governance file, not a unit test. It asserts, over every
reader-facing string in all three content files:

- **V-01** — no Tier 1 term anywhere a reader can see one, using `findTier1Terms()` from
  `src/mode/tier1-terms.ts` so the learning layer and the mode system enforce the _same_ list. The
  one exempt field is `accountingTerm`, which _names_ the concept being defined rather than using
  the vocabulary casually; `aliases` is exempt because it is search input and is never rendered.
- **V-02** — every concept carries its accounting term, and the term tooltip and glossary card both
  show it **in Simple mode too** ("Also called: Accounts receivable"), reversing to "In plain
  words: …" in Accounting mode. Hiding the vocabulary entirely would guarantee the reader never
  learns it, which contradicts G-05.
- **§13.1 voice** — exactly two sentences per term explanation, no exclamation marks, no "simply",
  no congratulation. Plus **FR-185**: a guidance line that reads as a definition ("The x is/means…")
  fails the suite, because "How to read this" must state the action, not the meaning.
- **FR-181 coverage** — every `TermKey` in the §13.2 dictionary has a glossary entry. Add a term to
  the dictionary without explaining it and the suite fails.

**FR-186.** Every explanation is written for this product. Nothing is reproduced, quoted or closely
paraphrased from any source text.

## B.4 The seam onto the mode system

The learning layer does **not** import `useMode` or `TERMINOLOGY` anywhere except one adapter file.
Everything else reads `LearningContext` (`learning-context.tsx`), whose value is three fields:

```ts
{ mode: 'simple' | 'accounting',
  wordingFor?: (conceptKey: string) => { simple: string; accounting: string } | undefined,
  scopeId?: string }
```

with a working default of Simple mode, the learning layer's own dictionary, and a shared first-run
scope. `LearningModeBridge` (`learning-mode-bridge.tsx`) is the single file that binds it to
`src/mode/` and to the founder id, and it is mounted once in `main.tsx` inside `AppModeProvider`.
Remove the bridge and every explanation falls back to Simple wording rather than disappearing;
that is the property that let the two modules be built at the same time.

Glossary keys **are** the mode system's `TermKey` values wherever the concept is in the §13.2
dictionary, so `<Term concept="grossProfit">`'s `data-term` attribute and this glossary line up
with no translation table between them.

## B.5 Where these appear

`HowToReadThis` is mounted on all five report screens today — Trial Balance, Profit & Loss, VAT
Summary, Founder Equity and the Reconciliation Report — directly under the "Back to Reports"
control, collapsed, and `print:hidden`. `TermTooltip` and `FirstRunExplanation` are available for
any screen to place at its own point of consequence (D5: explain where the thing happened, not in a
manual).

**Open gap.** `/glossary` has a route but no navigation entry: the sidebar's groups are built by
`src/mode/navigation.ts`, which the learning layer does not own. Until a "Glossary" item is added
there, the page is reachable only from a term tooltip or a first-run panel — which covers the
in-context path but not a reader who arrives with a question and no term in front of them.

<!-- END SECTION: The learning layer -->
