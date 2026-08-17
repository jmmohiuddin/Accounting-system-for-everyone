# Document 8 — UI/UX Specification

**Product:** Nimikh Books (working name)
**Companion to:** Document 2 (PRD), Document 7 (Wireframes)
**Inherits from:** `docs/DESIGN-SYSTEM.md` in the existing N-FOS repository
**Status:** v1.0 — the design contract
**Date:** 2026-08-17

> **How to use this document.** Document 7 shows _what goes where_. This document specifies _how it looks, behaves and speaks_. Where the two disagree, this one wins on visual and interaction detail and Document 7 wins on layout and content. Where either disagrees with the PRD on product behaviour, the PRD wins.
>
> **A note on inheritance.** N-FOS already has a real, enforced design system — 237 lines, with a rule that an undocumented component is a process violation rather than a shortcut. This document extends it; it does not replace it. Sections marked **[inherited]** are already built and should not be re-litigated. Sections marked **[new]** do not exist yet.

---

## 1. Design principles

Six principles. Every specification below is an application of one of them, and any decision that cannot be traced to one is decoration.

**D1 — The words are the design.** In most products, copy sits inside an interface. Here the copy _is_ the interface: "Paid from", "you already counted this sale when you invoiced", "this isn't a cost yet". A visually beautiful screen with accountant's vocabulary on it has failed at the product's only real job. Copy is reviewed with the same seriousness as layout.

**D2 — Quiet by default, loud only where it matters.** This is software people open every day, often under mild financial stress. It should feel calm. One accent colour, used sparingly. No gradients, no decorative motion, no celebration animations on a routine posting. Emphasis is earned by hierarchy and whitespace, not by colour.

**D3 — Every number is traceable.** No figure appears without a path to the entries behind it. A number the user cannot verify is a number they will not trust, and in this product trust is the entire proposition.

**D4 — Progressive disclosure, never progressive concealment.** Simple mode shows less; it never shows something _different_. Every figure visible in Simple mode is the same figure Accounting mode shows, computed the same way. Simplification that changes the answer is a lie.

**D5 — Explain at the point of consequence.** Not in a manual, not in an onboarding tour, not in a help centre. At the moment the concept starts mattering, once, dismissibly.

**D6 — Never rely on colour alone.** An overdue amount says "Overdue". A negative figure sits in parentheses. A failed check states what failed. **[inherited]** — already a rule in the existing design system, and it extends to every new surface.

---

## 2. The mode system

The single most important interaction decision in the product, and the one most likely to be got wrong.

### 2.1 What the modes are

|                     | Simple Business Mode                                | Accounting Mode                                                      |
| ------------------- | --------------------------------------------------- | -------------------------------------------------------------------- |
| **Reader**          | The owner. Rafiq, Nusrat.                           | The bookkeeper or accountant. Tanvir, Farhana.                       |
| **Vocabulary**      | "Money owed to you"                                 | "Accounts receivable (1200)"                                         |
| **Ledger surfaces** | Hidden                                              | Full — chart of accounts, journal, ledger, T-accounts, trial balance |
| **Entry creation**  | Named business actions only                         | Actions **plus** manual multi-line journal entries                   |
| **Debit / credit**  | Never visible, including in errors and empty states | Visible everywhere                                                   |
| **Account codes**   | Never visible                                       | Always visible                                                       |
| **Reports**         | Same reports, plain-language labels                 | Same reports, standard accounting labels                             |

### 2.2 The rules that make it safe

| #    | Rule                                                                                                                                                                                                                     |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| M-01 | Mode is a **per-user preference within a business**, not a per-business setting. A bookkeeper and an owner can be in the same books, in different modes, at the same time.                                               |
| M-02 | Mode changes **presentation only**. It never changes data, permissions, or which records exist.                                                                                                                          |
| M-03 | Every figure in Simple mode is reachable in Accounting mode and vice versa. **No Simple-mode-only data, no Accounting-mode-only data.**                                                                                  |
| M-04 | The switch is always available in the header, never buried in settings, and never demanded.                                                                                                                              |
| M-05 | Switching mode preserves the current screen wherever an equivalent exists. Simple's "Money owed to you" and Accounting's "1200 Accounts Receivable" are the same route.                                                  |
| M-06 | A user's mode preference persists per device and per business.                                                                                                                                                           |
| M-07 | **Permissions are independent of mode.** A Viewer in Accounting mode still cannot post. A bookkeeper in Simple mode still can. Conflating the two would make the mode switch a security surface, which it must never be. |

### 2.3 What the modes are _not_

Not a beginner/expert flag on the user record. Not a feature gate. Not a paywall. Not an onboarding stage the user graduates out of — many owners will stay in Simple mode permanently and that is a success, not an incomplete adoption.

### 2.4 The invitation, not the demand

Accounting mode is suggested, once, when behaviour indicates readiness: a user who has opened the same report five times, or clicked "Show me the accounting" three times, or invited an accountant. One dismissible suggestion, never repeated. Product goal G-05 targets ≥30% voluntary adoption within 90 days; a nagged user who switches is not evidence of anything.

---

## 3. Colour

**[inherited, extended]** — the palette below is N-FOS's existing token set. New tokens are marked.

### 3.1 Core tokens

| Token                                  | Light        | Dark       | Use                                       |
| -------------------------------------- | ------------ | ---------- | ----------------------------------------- |
| `--background`                         | `30 25% 97%` | `0 0% 4%`  | Page. A soft cream — **never pure white** |
| `--foreground`                         | `0 0% 4%`    | `0 0% 98%` | Body text                                 |
| `--card`                               | `30 20% 99%` | `0 0% 7%`  | Raised surfaces                           |
| `--muted` / `--secondary` / `--accent` | `30 18% 93%` | `0 0% 15%` | Fills, hovers, table zebra                |
| `--muted-foreground`                   | `0 0% 40%`   | `0 0% 60%` | Secondary text, labels, hints             |
| `--border` / `--input`                 | `30 15% 88%` | `0 0% 15%` | Rules and field edges                     |
| `--border-strong` **[new]**            | `30 12% 50%` | `0 0% 42%` | The edge of a control the user must find  |

**Why `--border-strong` exists.** A-09 requires ≥3:1 contrast for a UI component boundary, and `--border` is **1.23:1** against `--background` in light and **1.31:1** in dark — measured, not estimated. That is correct for a decorative rule between table rows and wrong for the edge of a segmented-control track, a filter chip, or an unselected card the user has to locate. The two cases were sharing one token, so one of them was always failing.

Use `--border` for separation and `--border-strong` wherever the line **is** the control. The new token measures 3.61:1 in light and 3.72:1 in dark. Recorded here rather than left as component-level precedent, per §21.

The warmth in the light palette is deliberate and worth preserving. A financial tool on pure white reads as a spreadsheet; the cream reads as paper.

### 3.2 The single brand accent

`--brand-accent: 15 68% 52%` — `#D85A30`, the terracotta from the logo. **Identical in both light and dark.**

Used for: one primary call to action per page, a notification dot, a single highlight. **Never** a background wash, never a table row colour, never a chart series colour by default.

If a screen has two terracotta elements, one of them is wrong.

### 3.3 Semantic states

Deliberately **not** brand-coloured, because a state is information, not identity.

| Token           | Meaning                             | Rule                                      |
| --------------- | ----------------------------------- | ----------------------------------------- |
| `--destructive` | Rejection, deletion, error          | Always paired with text — D6              |
| `--success`     | A check that passed, a paid invoice | Never used to mean "profit"               |
| `--warning`     | Approaching a threshold, overdue    | Always paired with the word               |
| `--info`        | Reserved, currently unused          | Do not use until it has a defined meaning |

### 3.4 Colour and financial meaning — the rules that matter

| #    | Rule                                                                                                                                                                                                                                            |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| C-01 | **Profit is not green and loss is not red.** A loss is a fact, not an error; colouring it red tells an owner they did something wrong when they may simply have bought a van. Negative figures use parentheses and the standard `--foreground`. |
| C-02 | **Overdue is `--warning` and also says "Overdue".**                                                                                                                                                                                             |
| C-03 | **A failed integrity check is `--destructive` and states what failed.** It is the one place in the product where alarm is proportionate.                                                                                                        |
| C-04 | Charts use the sequential and categorical palettes defined in §12, never the semantic tokens.                                                                                                                                                   |
| C-05 | Dark mode is a first-class target, not an afterthought. Every token has both values, and the accent is unchanged across them by design.                                                                                                         |

---

## 4. Typography

**[inherited]** — system font stack, no webfont. The reasoning holds: this is a working tool opened daily, not a marketing site, and a webfont buys nothing that justifies the load or the flash.

```
--font-sans: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto,
             "Helvetica Neue", Arial, "Noto Sans Bengali", sans-serif;
--font-mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
```

**[new]** `"Noto Sans Bengali"` is appended for Bengali-script rendering, which the existing stack does not cover.

### 4.1 Scale

| Role       | Size       | Weight | Use                            |
| ---------- | ---------- | ------ | ------------------------------ |
| Display    | `text-3xl` | 600    | Page title, one per screen     |
| Heading    | `text-2xl` | 600    | Section title                  |
| Subheading | `text-lg`  | 600    | Card title                     |
| Body       | `text-sm`  | 400    | Everything                     |
| Caption    | `text-xs`  | 400    | Hints, metadata, table headers |

### 4.2 Numeric typography — the rules that are load-bearing

| #     | Rule                                                                                                                                                                                                                                                                                                                                       |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| N-01  | **Every monetary figure uses `font-variant-numeric: tabular-nums`.** Non-tabular figures in a column of money is the single most common typographic failure in accounting software — digits fail to align and the eye cannot scan a column. **[inherited]**                                                                                |
| N-02  | Money is **right-aligned** in every table, always.                                                                                                                                                                                                                                                                                         |
| N-03  | **Negatives in parentheses, never with a minus sign** — `(৳ 4,29,000)`. This is the convention the source book uses on every statement it presents, and every accountant reading the output expects it. It applies to prose as well as tables: an error message says "৳ 2,300 short", not "−৳ 2,300". **[new]**                            |
| N-03a | **Variance and change columns are the one exception**, and they use explicit `+` and `−` signs on both directions — `+82,500`, `−1,33,933`. A parenthesised figure in a change column reads as a negative _balance_ rather than a decrease, which is the opposite of the intended meaning. Label the column "Change" and sign every value. |
| N-04  | Bangladeshi digit grouping — `৳ 21,15,465`, not `৳ 2,115,465`. Lakh/crore grouping is what a Bangladeshi reader parses without effort. Locale-driven, not hard-coded. **[new]**                                                                                                                                                            |
| N-05  | Currency symbol on the figure in isolation and on totals; omitted on repeated rows within one column where the column header carries it. Never omitted where a figure could be mistaken for a quantity.                                                                                                                                    |
| N-06  | Percentages to one decimal — `32.0%`, not `32%`. A percentage rendered without its decimal in a column where others carry one breaks the digit alignment N-01 exists to protect. Ratios to one decimal. Quantities to as many decimals as the unit genuinely has.                                                                          |
| N-07  | A figure that cannot be computed renders as **"not meaningful"** — never `0`, never `∞`, never `—`, never blank. FR-164.                                                                                                                                                                                                                   |

---

## 5. Spacing, layout and grid

**Base unit 4px.** Spacing steps: 4 · 8 · 12 · 16 · 24 · 32 · 48 · 64.

| Context                   | Spacing                |
| ------------------------- | ---------------------- |
| Within a form field group | 4                      |
| Between form fields       | 12                     |
| Card padding              | 16 desktop / 12 mobile |
| Between cards             | 12                     |
| Between page sections     | 24                     |
| Page margin               | 24 desktop / 16 mobile |

**Layout containers**

| Container | Max width | Use                                                                                 |
| --------- | --------- | ----------------------------------------------------------------------------------- |
| Form      | 560px     | Single-column entry — never wider; long line lengths make forms feel like paperwork |
| Reading   | 720px     | Explanations, glossary, confirmations                                               |
| Report    | 1180px    | Statements and tables                                                               |
| Full      | none      | Ledger, journal, reconciliation workspace                                           |

**Grid.** Twelve columns on desktop, one on mobile. Components use **container queries** rather than viewport media queries wherever they can appear in more than one context — a stat card in the sidebar and the same card in the main column should adapt to their own width, not the window's. (Container queries are Baseline widely available since 2023 and need no fallback.)

---

## 6. Components

**[inherited]** — 13 primitives and 6 composites already exist and are documented in the N-FOS design system. They carry forward unchanged unless noted.

### 6.1 Existing primitives

Button (6 variants, 4 sizes) · Card · Input · **Select — native `<select>`, deliberately not a custom combobox** so keyboard and mobile behaviour come from the browser · Textarea · Label · Table · Dialog · Confirm Dialog · Badge · Alert · Skeleton · Toast.

### 6.2 Existing composites

Stat Card · Timeline Item · Report Card · Empty State · Query Boundary · Cursor Pagination.

### 6.3 New components required

| Component             | Purpose                                                                                                    | Notes                                                                                                                                                          |
| --------------------- | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Tooltip / Popover** | The learning layer. Term explanations on hover and tap.                                                    | Does not exist today, and the learning layer is impossible without it. Use the native Popover API with anchor positioning; must work on touch, not hover-only. |
| **Consequence Panel** | The plain-language confirmation (screen 10).                                                               | The highest-value new component in the product. Renders label / before → after triples from the posted entry.                                                  |
| **Action Picker**     | The "What happened?" grid.                                                                                 | Grouped, searchable, keyboard-navigable cards.                                                                                                                 |
| **Action Form Shell** | One guided form per business action.                                                                       | Extends the existing posting-form shell; adds the first-run explanation slot and the proof-capture slot.                                                       |
| **Statement Table**   | Financial statement rendering.                                                                             | Sections, indentation, subtotal rules, double-underline totals, comparative columns, drill-through on every figure.                                            |
| **T-Account**         | Two-column single-account view.                                                                            | Debit left, credit right, opening and closing balances.                                                                                                        |
| **Checklist**         | Period close, onboarding setup.                                                                            | Steps with done / current / blocked states; a blocked step must name its blocker.                                                                              |
| **Aging Matrix**      | AR and AP aging.                                                                                           | Party × bucket, every cell drillable.                                                                                                                          |
| **Layer Table**       | Inventory cost layers and consumption.                                                                     | Makes COGS traceable to specific purchases.                                                                                                                    |
| **Schedule Table**    | Depreciation, amortization, loan repayment.                                                                | Posted rows visually distinct from scheduled rows.                                                                                                             |
| **Command Palette**   | Global search.                                                                                             | ⌘K / Ctrl-K.                                                                                                                                                   |
| **Mode Switch**       | Simple ↔ Accounting.                                                                                       | Header, persistent, two states, no third.                                                                                                                      |
| **App Header**        | The persistent product chrome.                                                                             | Logo · global search · period selector · mode switch · Record · account menu. Present on every screen except the pre-setup onboarding steps.                   |
| **Tabs**              | Sub-views within one record — ledger vs. T-account, product overview vs. cost layers.                      | Underline style, keyboard-navigable, one row only; never nested.                                                                                               |
| **Filter Chips**      | Multi-state list filters — All / Overdue / Low stock.                                                      | Distinct from Badge, which is read-only status. Chips are interactive and reflect a query.                                                                     |
| **Segmented Control** | Mutually exclusive view switches — Month/Quarter/Year, Accrual/Cash, Unadjusted/Adjusted, Direct/Indirect. | `radiogroup` semantics, **not** a row of toggle buttons — the options are exclusive and assistive tech should say so.                                          |
| **Capture Dropzone**  | Attaching proof to an action or a bill.                                                                    | Drag, click and camera on mobile. Never hover-only.                                                                                                            |

### 6.4 Component states — the checklist

Every component ships with all applicable states specified, or it does not ship:

`default` · `hover` · `focus-visible` · `active` · `disabled` · `loading` · `error` · `empty` · `read-only`

**Read-only is not the same as disabled.** A Viewer sees read-only content — legible, full contrast, no interaction affordance. A disabled control is dimmed and signals "not right now". Confusing them makes a Viewer feel broken rather than scoped.

**"Applicable" is doing real work in that sentence. [new]** `read-only` is meaningless for NAVIGATION: switching a tab or opening the command palette is reading, not editing, and a Viewer must never be locked out of a sub-view they are entitled to see. Tabs and the Command Palette therefore omit `readOnly` from their prop types entirely, so a caller cannot set it by accident. What a Viewer may reach through the palette is a property of the items passed to it, not a mode on the overlay. Any other component that is purely a way of _looking at_ something inherits the same exemption.

---

## 7. Data display

### 7.1 Tables

| #    | Rule                                                                                                                                                                       |
| ---- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| T-01 | Text left, money right, dates left, quantities right.                                                                                                                      |
| T-02 | Column headers `text-xs`, `--muted-foreground`, 600 weight.                                                                                                                |
| T-03 | Row separators only — no vertical rules, no zebra striping. Zebra fights with the section shading financial statements need.                                               |
| T-04 | Subtotals: 1.5px rule above, bold. Grand totals: double rule below. The double underline is not decoration; it is the convention that tells an accountant "this is final". |
| T-05 | Section headers within a statement use `--muted` fill and bold text.                                                                                                       |
| T-06 | Indentation of 22px marks a component of the line above (accumulated depreciation under cost at cost).                                                                     |
| T-07 | Every figure cell is a drill-through target — cursor, underline on hover, keyboard-reachable.                                                                              |
| T-08 | Sticky header on any table that can exceed one screen.                                                                                                                     |
| T-09 | No sortable data grid until there is evidence one is needed. **[inherited decision]** — deferred as speculative complexity, and that judgement still holds.                |

### 7.2 Financial statements

Statements are the product's most formal output and the surface an accountant judges. They follow print conventions even on screen:

- Right-aligned tabular figures, negatives in parentheses.
- Section → line → subtotal → total hierarchy expressed by weight and rule, not by colour.
- Comparative columns to the right of the current period, variance last.
- Basis and period stated in the header of **every** statement, always (INV-18).
- Generation timestamp in the footer.
- Cross-statement assertions stated in words: "৳ 21,15,465 = ৳ 7,73,367 + ৳ 13,42,098".

### 7.3 Dates

`17 Sep 2026` in tables. `17 September 2026` in headers and prose. Relative time only for activity feeds ("2 hours ago") and never for anything with accounting significance — an entry date is never "yesterday".

---

## 8. Forms

| #    | Rule                                                                                                                                                                                                   |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| F-01 | **Every field has a visible label.** Placeholder-as-label is banned. **[inherited]**                                                                                                                   |
| F-02 | Placeholders show an example value, never an instruction.                                                                                                                                              |
| F-03 | Hints sit below the field, `text-xs`, `--muted-foreground`.                                                                                                                                            |
| F-04 | Errors render **inline, below the field, in `--destructive`** — never as a toast. A toast for a field error is a message the user cannot re-read. **[inherited]**                                      |
| F-05 | Required fields are marked; optional fields say "optional" where the balance of the form makes it ambiguous.                                                                                           |
| F-06 | Money inputs accept what people actually type — `52,000`, `৳52000`, `52 000` — and normalize on blur.                                                                                                  |
| F-07 | Date inputs default sensibly (usually today) and are never ambiguous about format.                                                                                                                     |
| F-08 | **Derived values are shown, not asked.** An invoice due date computed from customer terms is displayed and editable, never a required input.                                                           |
| F-09 | Submit is disabled only when the form is genuinely un-submittable, and the reason is visible. A disabled button with no explanation is a dead end.                                                     |
| F-10 | A form that failed to save preserves everything the user typed.                                                                                                                                        |
| F-11 | **No form performs or displays business validation of its own.** It collects fields and renders the backend's answer. **[inherited]** — and it is what stops the client and the engine drifting apart. |

---

## 9. Print and PDF

Statements are printed, emailed and filed. Print is a first-class output, not a fallback.

| #    | Rule                                                                                                      |
| ---- | --------------------------------------------------------------------------------------------------------- |
| P-01 | Every report prints from the same template it renders from — print is a media query, not a second design. |
| P-02 | Light logo variant, business name, report title, period or as-at date, basis.                             |
| P-03 | Footer: page number, generation timestamp with timezone, and a confidentiality line.                      |
| P-04 | Right-aligned tabular numerals; negatives in parentheses.                                                 |
| P-05 | **Never rely on colour** — an overdue amount must say "Overdue" in print. **[inherited]**                 |
| P-06 | Table headers repeat on every page; section totals never orphan from their section.                       |
| P-07 | PDF is rendered server-side from the same HTML template, so screen and paper cannot diverge.              |

---

## 10. Interaction and motion

**Motion is functional only.** It explains a spatial or state relationship, or it does not exist.

| Purpose                         | Duration | Easing        |
| ------------------------------- | -------- | ------------- |
| Micro-feedback — hover, press   | 100ms    | `ease-out`    |
| State change — expand, reveal   | 180ms    | `ease-out`    |
| Overlay entry — dialog, popover | 200ms    | `ease-out`    |
| Overlay exit                    | 140ms    | `ease-in`     |
| Page-level transition           | 240ms    | `ease-in-out` |

**[new] In-control busy state.** §11.4's skeletons cover a page or a section, where the shape of what is coming is known. They do not cover a control that is briefly busy — a segment switch waiting on a fetch, one file uploading. Use a skeleton wherever the resulting shape is known, and a small spinner carrying `motion-reduce:animate-none` where it is not. **Progress is reported as a word — "Uploading…" — never as a counting percentage**, for the same reason a figure must never animate upward: a number climbing toward its real value is untrustworthy, and it is worse when the thing being counted is the user's own document.

**Rules.** Nothing animates on a routine posting — no confetti, no bounce, no celebration. A posting is a normal act performed many times a day and celebrating it is condescending by the fifth repetition. `prefers-reduced-motion: reduce` removes all non-essential motion, and everything the product does remains fully usable without any of it. Never animate a number counting up: a figure that scrolls through wrong values on its way to the right one is the opposite of trustworthy.

---

## 11. Feedback, states and errors

### 11.1 The consequence panel — the product's signature interaction

Specified in full because it is the largest single UX gap in the current implementation and the thing most likely to be under-built.

After **every** posted business action:

1. A quiet confirmation of what was recorded, in the user's own framing.
2. **What changed** — two to four before → after pairs, drawn from the posted entry.
3. **What did not change, where its absence would confuse** — "Money on hand: no change".
4. Where relevant, one short paragraph explaining _why_.
5. Actions: record another · the natural next step · "Show me the accounting" · undo.

**Hard requirements:**

| #     | Rule                                                                                                                                                                                                                                              |
| ----- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| CP-01 | Generated from the **posted entry**, never from the form input. If the engine did something other than what the form implied, this panel says what the engine actually did. A confirmation derived from the input is a confirmation that can lie. |
| CP-02 | Never a toast. This is content the user reads, not a notification they dismiss.                                                                                                                                                                   |
| CP-03 | "Show me the accounting" is opt-in, one click, and **never the default destination**.                                                                                                                                                             |
| CP-04 | Undo is offered here, described as a correction, not as a deletion.                                                                                                                                                                               |

### 11.2 Errors

Every error states **what happened, why, and what to do**, in the user's language:

> **Couldn't record this**
> This would leave your cash drawer ৳ 2,300 short, and you can't spend money that isn't there. Either record the money coming in first, or pay from a different account.
> [Pay from the bank instead] [Record money coming in]

Never a raw technical message. Never an error code alone — a support reference may accompany plain language, never replace it. Never a failure that leaves partial state.

### 11.3 Empty states

**[inherited]** — icon, plain-language title, description of what will appear here, one action. Never a bare "No data".

**[new] Two sizes, not one.** The pattern above is specified at page or section scale, and a 64px centred block is larger than the 44px control it would replace inside a segmented control or a chip bar. A **compact** layout of the same four required parts — icon, plain-language title, description, one action — is sanctioned for in-control use, so the next person does not invent a third variant. It is a different size, never a different pattern; dropping the description or the action to save space makes it a bare "No data" again.

**[new] The honest-empty rule.** Where a figure genuinely cannot be computed yet, say so and say when it will be: _"Not enough history yet — we need about three months before this comparison means anything. You've got five weeks."_ A fabricated zero on a trend is a number the user will act on. N-FOS already does this correctly on its runway widget, and the rule should be general.

### 11.4 Loading

Content-shaped skeletons, never a full-screen spinner. **[inherited]** Sections load independently so a slow report never blocks a fast one. **[inherited]** Anything over 5 seconds moves to background generation with progress and a notification on completion.

---

## 12. Charts

Charts are rare in this product and should stay rare — a table of figures is usually more useful to someone who needs to act on the numbers. Where a chart earns its place (a ratio trend, a cash forecast):

- One categorical palette, one sequential palette, defined once and shared. **Never** the semantic tokens — a green bar must not imply "good".
- Every chart has an accessible table equivalent, reachable, not hidden.
- Axes labelled with units. No dual axes.
- No 3D, no donut with more than four segments, no pie charts for anything a bar would show better.
- Direct labelling in preference to a legend wherever there is room.
- Chart colours must pass contrast against both light and dark backgrounds.

---

## 13. Voice and terminology

### 13.1 Voice

**Plain, specific, calm, and never patronising.** The user is not a child; they are an expert in their own business who has not been taught accounting. Sentences are short. Jargon is either avoided or immediately explained. The product does not apologise excessively, does not use exclamation marks, and does not congratulate the user for routine work.

**Bad:** "Oops! Something went wrong 😕 Please try again later."
**Good:** "That didn't save — your connection dropped. Nothing was recorded and what you typed is still here."

### 13.2 The terminology dictionary

This table is normative. The Simple column is what appears in Simple mode; the Accounting column is what appears in Accounting mode; both refer to the same thing.

| Simple Business Mode                        | Accounting Mode                     | Never say                                    |
| ------------------------------------------- | ----------------------------------- | -------------------------------------------- |
| Money owed to you                           | Accounts receivable                 | Debtors, AR                                  |
| Money you owe                               | Accounts payable                    | Creditors, AP                                |
| Categories                                  | Chart of accounts                   | —                                            |
| What you own                                | Assets                              | —                                            |
| What you owe                                | Liabilities                         | —                                            |
| What's left / your share                    | Owner's equity                      | Net worth (means something else to a person) |
| Profit kept in the business                 | Retained earnings                   | —                                            |
| Money you took out for yourself             | Owner's drawings / distributions    | Salary (it is not one)                       |
| What your sales cost you                    | Cost of goods sold                  | COGS                                         |
| Left after cost                             | Gross profit                        | Margin (unqualified)                         |
| Running costs                               | Operating expenses                  | Overheads, opex                              |
| Wear on your equipment / spreading the cost | Depreciation                        | —                                            |
| Written off so far                          | Accumulated depreciation            | —                                            |
| Worth on your books                         | Net book value                      | —                                            |
| Stock                                       | Inventory                           | —                                            |
| Money you paid ahead                        | Prepaid expenses                    | —                                            |
| Money you've been paid for work not done    | Deferred / unearned revenue         | —                                            |
| Used but not yet billed                     | Accrued expenses                    | —                                            |
| Closing the month                           | Period close                        | —                                            |
| What we recorded                            | Journal entry                       | —                                            |
| Correction                                  | Reversal                            | Delete, undo (in Accounting mode)            |
| Where you keep money                        | Money locations                     | Bank accounts (only some are)                |
| Bank matching                               | Reconciliation                      | —                                            |
| Two-step sign-in                            | MFA / TOTP                          | —                                            |
| When the work happened                      | Accrual basis                       | —                                            |
| When the money moved                        | Cash basis                          | —                                            |
| What you own & owe                          | Balance Sheet                       | —                                            |
| What you made                               | Income Statement / Profit & Loss    | —                                            |
| Where your cash went                        | Cash Flow Statement                 | —                                            |
| Profit kept in the business                 | Statement of Retained Earnings      | —                                            |
| Check everything adds up                    | Trial balance                       | —                                            |
| Profit from trading                         | Operating profit / operating income | —                                            |
| Profit for the month                        | Net income / profit before tax      | —                                            |
| Stock loss                                  | Shrinkage / inventory write-down    | —                                            |
| Delivery in                                 | Freight-in                          | —                                            |
| Oldest stock goes first                     | FIFO                                | —                                            |
| Newest stock goes first                     | LIFO                                | —                                            |
| Average what you paid                       | Weighted average cost               | —                                            |
| Where the difference is parked              | Suspense account                    | —                                            |
| Starting balance / balance at the end       | Opening balance / closing balance   | —                                            |
| How overdue                                 | Ageing / aging                      | Use **aging**, one spelling, everywhere      |
| Left after cost                             | Gross profit                        | Margin, unqualified                          |
| Wear on your equipment                      | Depreciation                        | —                                            |

### 13.3 Two tiers of rule — and the difference matters

Applying one absolute ban to every row of the table above is what makes terminology rules get quietly ignored. There are two tiers.

**Tier 1 — hard-banned in Simple mode, no exceptions.** Debit · credit · journal · journal entry · ledger · general ledger · trial balance · account code or number · posting · T-account · normal balance · contra · accrual · double-entry. These are the terms PRD GAC-06 names, and a user who meets one has been failed by the interface.

**Tier 2 — preferred wording.** Everything else in the dictionary. "Left after cost" is better than "gross profit" for a shop owner, and the product should say it — but a user who reads "gross profit" has not been harmed, and forcing an awkward paraphrase in a context where the standard term is genuinely clearer is worse than using it. Use the Simple term by default; where the Accounting term is unavoidable or clearly better understood, pair it as secondary text rather than contorting the sentence.

**Rule V-01.** No Tier 1 term appears anywhere in Simple mode — including in error messages, empty states, tooltips, emails, notifications, navigation labels and PDF exports. This is the most frequently violated rule in products of this kind, and the violations are almost always in error text and navigation, because both are written last and reviewed least. N-FOS already leaks a raw GL code — "Posts a real journal entry immediately (6900 Office Expenses)" — into a user-facing dialog, and it leaks the word _journal_ in the same sentence.

**Rule V-01a.** Navigation is part of the interface. A sidebar that reads "Chart of accounts · Journal · General ledger · Trial balance" in Simple mode has broken V-01 on every screen at once, regardless of what the screens themselves say.

**Rule V-01b.** Content that must not appear in a mode is **removed from the DOM**, not dimmed or visually hidden. Reduced-opacity text is still selectable, still copied, still printed, and still read aloud by a screen reader — so it has been hidden from exactly the users who could most easily ignore it, and left in place for the ones who cannot.

**Rule V-02.** The Accounting term is always _available_ in Simple mode via the learning layer, on tap. Hiding the vocabulary entirely would prevent the user ever learning it, which contradicts G-05.

---

## 14. The learning layer

| Pattern                      | Trigger                                                      | Behaviour                                                                                     |
| ---------------------------- | ------------------------------------------------------------ | --------------------------------------------------------------------------------------------- |
| **Term tooltip**             | Tap or hover on any accounting term                          | Two sentences, plus the user's own current figure where one exists. Dismisses on outside tap. |
| **First-run explanation**    | First time a user performs an action involving a new concept | One panel, inline, dismissible, shown **once**. Findable afterwards in the glossary.          |
| **Consequence "why"**        | On the confirmation panel, where the outcome could surprise  | One short paragraph. §11.1.                                                                   |
| **"Show me the accounting"** | User-initiated, from any confirmation                        | The entry, line by line, each line described in words.                                        |
| **"How to read this"**       | On every report                                              | Specific to that report, stating the action, not the definition.                              |
| **Glossary**                 | Search or navigation                                         | Every concept in Document 1, each with the user's own numbers where applicable.               |

**Rules.** Explain once, then get out of the way. Never block. Never a modal tour. Never a progress bar through a curriculum — this is a product, not a course. Every explanation is original writing; **nothing is reproduced from any source text.**

---

## 15. Responsive

| Breakpoint | Width    | Behaviour                                                                                                                                                                   |
| ---------- | -------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Mobile     | < 640    | Single column. Bottom tab bar: Dashboard · Record · Reports · More. Sidebar becomes a sheet. Tables become stacked cards or scroll horizontally with a sticky first column. |
| Tablet     | 640–1024 | Two columns. Sidebar collapses to icons.                                                                                                                                    |
| Desktop    | > 1024   | Full layout.                                                                                                                                                                |

**Phone-first for capture, desktop-first for analysis.** Recording an expense happens standing in a shop; reading a Balance Sheet happens at a desk. The Record flow is designed at 390px and scaled up; statements are designed at 1180px and made survivable below.

**What must work on a phone:** the entire Record flow, the dashboard, receipt photo capture, customer and supplier lookup, invoice sending, approving an overdue reminder.

**What is desktop-primary but must remain readable on a phone:** the reconciliation workspace, the journal, the general ledger, statements, the close checklist.

**Rule R-01.** A financial table on a phone scrolls horizontally with a frozen first column. It is never truncated with an ellipsis and never silently drops columns — a figure the user cannot see is worse than a figure they must scroll to.

---

## 16. Accessibility

**WCAG 2.1 AA, across the product.** **[inherited]** — largely met today and to be maintained, not rediscovered.

| #    | Requirement                                                                                                                                                                                                       |
| ---- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A-01 | Full keyboard navigation with a visible focus ring on every interactive element.                                                                                                                                  |
| A-02 | Accessible name on every control, including icon-only ones.                                                                                                                                                       |
| A-03 | Colour is never the sole carrier of meaning. D6.                                                                                                                                                                  |
| A-04 | 44×44px minimum touch target.                                                                                                                                                                                     |
| A-05 | No hover-only interaction — every hover affordance has a tap and a keyboard equivalent. This is why the learning-layer tooltip must be a popover, not a CSS hover.                                                |
| A-06 | Financial tables use real `<table>` semantics with `<th>` scope, a caption, and a summary where the structure is non-obvious. Screen-reader users are among the people most poorly served by accounting software. |
| A-07 | Live regions announce posting outcomes and verification results.                                                                                                                                                  |
| A-08 | `prefers-reduced-motion` honoured throughout.                                                                                                                                                                     |
| A-09 | Text contrast ≥ 4.5:1, UI component contrast ≥ 3:1, in **both** themes.                                                                                                                                           |
| A-10 | Zoom to 200% without loss of content or function.                                                                                                                                                                 |
| A-11 | Form errors are programmatically associated with their field, not only visually adjacent.                                                                                                                         |

---

## 17. Iconography

**[inherited]** — lucide-react, stroke width 2, `currentColor`, sizes limited to 16px and 20px. Accessible label on every icon-only control. **No emoji anywhere in the product surface.**

**[new]** Icons never carry meaning alone in a financial context. A red triangle next to a figure means nothing without the word beside it.

---

## 18. Performance as an experience requirement

| Interaction                             | Target                                                            |
| --------------------------------------- | ----------------------------------------------------------------- |
| Record a business action → confirmation | < 300ms                                                           |
| Dashboard                               | < 800ms                                                           |
| A financial statement                   | < 1.5s                                                            |
| Ledger page                             | < 500ms                                                           |
| Anything longer                         | Background generation with progress and a completion notification |

**Rule PF-01.** The interface never blocks on a slow section. Independent query boundaries per dashboard widget and per report section. **[inherited]** — already implemented and worth protecting.

**Rule PF-02.** The PWA caches the app shell and **never** caches API responses. A financial app must never let someone look at a stale balance offline and believe it is current. **[inherited]** — this is exactly right and must survive any future offline work.

---

## 19. Handoff and governance

The existing N-FOS governance rules apply to design work unchanged, and they are the reason its interface is coherent:

| #    | Rule                                                                                                                                                         |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| G-01 | **No screen introduces a new colour, typeface, spacing value, icon or pattern on its own.** If it is not in this document, it does not ship. **[inherited]** |
| G-02 | Adding a component without documenting it in the same commit is a process violation, not a shortcut. **[inherited]**                                         |
| G-03 | Every component ships with all applicable states from §6.4.                                                                                                  |
| G-04 | Every user-facing string is reviewed against the terminology dictionary before merge — **including error strings**, which are where the rule is broken.      |
| G-05 | Every screen is checked in both modes, both themes, and at 390px before it is considered done.                                                               |
| G-06 | Design tokens live in code as the single source of truth; this document describes them and never diverges from them.                                         |

### 19.1 Definition of done, for a screen

- [ ] All states designed and built — §6.4
- [ ] Both modes checked; no Accounting term leaks into Simple mode
- [ ] Light and dark checked
- [ ] 390px, 768px, 1440px checked
- [ ] Keyboard path complete, focus visible throughout
- [ ] Screen reader pass on the primary flow
- [ ] Every figure drills through
- [ ] Copy reviewed against §13.2
- [ ] Print output checked, if the screen produces a document
- [ ] Empty, loading and error states all real, none placeholder

---

## 20. Open design decisions

Decisions that need making before the phase that depends on them, recorded so they are made deliberately rather than by default.

| #     | Decision                                                                                                                                                                                                                                                                                                                                                                                        | Recommendation                                                                                                                                                                                                                       | Needed by |
| ----- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------- |
| DD-01 | Does Simple mode ever expose an account picker, or only categories?                                                                                                                                                                                                                                                                                                                             | **Categories only.** The underlying account is visible on tap in the learning layer.                                                                                                                                                 | MVP       |
| DD-02 | Is the mode switch in the header, or in the user menu?                                                                                                                                                                                                                                                                                                                                          | **Header, always visible.** In the menu it will not be discovered, and G-05 depends on discovery.                                                                                                                                    | MVP       |
| DD-03 | ~~Full page or inline panel for the consequence panel?~~ **Decided: a full-width panel that replaces the form on both.** Keeping the completed form on screen alongside was tempting, but it splits attention at exactly the moment the user should be reading what changed, and it makes the panel a sidebar on mobile where it is most important. Wireframe screen 10 shows the decided form. | _decided_                                                                                                                                                                                                                            |
| DD-04 | Does the dashboard differ by role as well as by mode?                                                                                                                                                                                                                                                                                                                                           | **No.** Role controls what can be done, not what can be seen — Viewer sees the same dashboard without the action buttons. Two axes of variation is one too many.                                                                     | MVP       |
| DD-05 | Bengali-language UI, or English only at launch?                                                                                                                                                                                                                                                                                                                                                 | **English at launch, with the layout built for Bengali from the start** — Noto Sans Bengali in the stack, no fixed-width labels, no text baked into images. Retrofitting a script is expensive; leaving room for one is nearly free. | MVP       |
| DD-06 | Dark mode at launch or later?                                                                                                                                                                                                                                                                                                                                                                   | **At launch.** Every token already has both values; the cost is checking, not building.                                                                                                                                              | MVP       |
| DD-07 | Do statements get a dedicated print-optimised theme, or the same theme with print rules?                                                                                                                                                                                                                                                                                                        | **Same theme, print rules.** P-01.                                                                                                                                                                                                   | Phase 5   |

---

## 21. What Document 7 and this document leave to the build

Neither document specifies: exact pixel values within a component (tokens govern), copy for every string in the product (voice and dictionary govern), or the visual treatment of screens not wireframed (composition from documented parts governs).

If a build decision cannot be resolved from these two documents plus the existing design system, that is a gap in the documents and it should be closed here rather than decided silently in a component file. **[inherited principle]** — it is how the existing design system stayed coherent across 35 screens and it will matter more across 79.

---

---

## 22. Verification pass

This document and Document 7 were reviewed adversarially against the PRD before release. Corrections applied:

**Rules the documents were breaking themselves.** The spec's own error-message example used a minus sign, violating N-03 two sections earlier; percentages appeared without their decimal in several wireframes, violating N-06. Both fixed, and N-03a added because change columns are a genuine exception that the original rule did not carve out.

**Simple-mode leakage.** The wireframe kit's own in-frame sidebar rendered "Chart of accounts · Journal · General ledger · Trial balance" on _every_ Simple-mode screen — the rule broken on 46 screens at once, by navigation rather than by content. Fixed, and V-01a added, because the reviewable surface for a terminology rule is not only body copy. The dimmed-not-removed pattern for Accounting-mode invitations was also removed (V-01b): 35% opacity hides text from sighted users and from nobody else.

**The dictionary was too absolute to be followed.** Treating "gross profit" as exactly as dangerous as "credit" is how terminology rules get ignored wholesale. §13.3 now separates the fourteen genuinely banned terms from the preferred-wording set.

**Undocumented components.** Tabs, filter chips, segmented controls, the capture dropzone and the app header itself were all used in the wireframes and absent from §6.3 — a G-01/G-02 violation in the document that defines G-01. All now specified.

**The worked example did not add up.** Document 7's Rafiq Electronics dataset had a trial balance that failed to balance by ৳ 1,00,000, a cash flow statement whose opening cash contradicted the balance sheet by ৳ 1,02,600, two different receivables totals for the same date, and a depreciation line whose components fell ৳ 1,611 short of their own total. The entire example has been rebuilt on one derived dataset and is now machine-checked: the trial balance balances, both balance sheet columns satisfy A = L + E, the retained-earnings roll-forward ties, the cash flow ties out in both direct and indirect form, the COGS worksheet foots, and every ratio is derivable from the statements shown.

That last one is the finding worth dwelling on. A wireframe kit for an accounting product whose numbers do not tie is not a cosmetic problem — it is the product's central claim, failing in the artefact meant to demonstrate it.

---

**End of Document 8.**
