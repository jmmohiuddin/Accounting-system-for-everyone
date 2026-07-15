# NIMIKH FOS — DEVELOPMENT SPECIFICATION

## v1.0 — Companion to Architecture v4.0 (LOCKED)

**Relationship to the Architecture:** [NIMIKH-FOS-ARCHITECTURE.md](NIMIKH-FOS-ARCHITECTURE.md) v4.0 is locked and defines the vision, business rules, accounting rules, database philosophy, security, and modules — it does not change while V1 is being built. **This document is expected to evolve** as Phase 1–6 proceed: schema details get filled in, screens get refined, test cases accumulate. Changing this document never requires reopening the Architecture; it only would if a change here revealed that a locked rule was wrong — which should be rare, precisely because of the audit that preceded the lock.

Every rule ID referenced below (BR-, AR-, EQ-, RES-, TL-, etc.) is defined in the Architecture document — this spec tells developers _how_ to build what that document requires, not what to build.

---

# TECHNOLOGY STACK (Decision, 2026-07-15)

| Layer                | Choice                                                                                                                                                    |
| -------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Backend runtime      | Node.js + TypeScript                                                                                                                                      |
| Backend framework    | Fastify                                                                                                                                                   |
| Database             | PostgreSQL (single shared instance — Architecture §24 SEC-04, hard constraint)                                                                            |
| ORM                  | Prisma                                                                                                                                                    |
| Web frontend         | React (Vite)                                                                                                                                              |
| Styling / components | Tailwind CSS + shadcn/ui                                                                                                                                  |
| Real-time            | WebSocket (`@fastify/websocket`)                                                                                                                          |
| Future client        | Android (native), consuming the same backend API — not a Phase 1–6 deliverable, but a hard design constraint on every endpoint from Phase 1 onward (§2.3) |

**Why this fits the locked architecture:** shadcn/ui's restrained, composable components suit the Apple/Notion/Linear/Stripe design bar (Architecture §28) directly. Fastify + Prisma + Postgres gives first-class TypeScript typing end-to-end and full control over raw SQL where the Architecture's database triggers require it (§2.2 below). The API-first requirement — one backend, business logic lives only there, multiple thin clients — is what makes adding Android later require zero backend redesign, exactly as specified.

---

# BRANDING & VISUAL IDENTITY (MANDATORY, added 2026-07-16)

## Rule

**The official Nimikh logo, and only the official Nimikh logo, is the brand identity of this
application, on every platform, forever.**

- Do **not** create a new logo.
- Do **not** redesign the logo.
- Do **not** generate a placeholder logo — not even temporarily, not even in a test/demo screen.
- Every screen, document, and platform below uses the official asset, with no exception, from
  the day it is first built:

  Login Screen · Loading/Splash Screen · Sidebar · Top Navigation · Dashboard · Reports (PDF) ·
  Print Layout · Exported Documents · Browser Favicon · Web App Icon · Future Android App ·
  Future Desktop App

## Canonical Source of Truth

```
brand/                      ← repo root, single source of truth for every client
  README.md                 ← full manifest, extracted colors/fonts, do-not-regenerate notice
  icon.svg                  ← mark only (favicon, app icons)
  icon-512.png              ← raster fallback / source for other fixed sizes
  logo-light.svg / .png     ← mark + wordmark + tagline, for light backgrounds
  logo-dark.svg  / .png     ← mark + wordmark + tagline, for dark backgrounds

apps/web/public/brand/      ← served copy for the web app (favicon links, <img> tags);
                               file-identical to /brand — if the source is ever replaced,
                               update both locations
```

These six files were provided by the founder and copied byte-for-byte from
`E:\nimikh\Logo\` — see `brand/README.md` for the full manifest, the exact hex colors and
typefaces extracted from the SVG source, and which historical exploration files (design
iteration HTML mockups) are explicitly **not** official and must never be resurrected.

**When Android or Desktop clients are built (Future Version), they consume the root `brand/`
folder as their source — never a hand-redrawn platform-native icon.** Generating a required
platform format (Android adaptive icon layers, a multi-resolution `.ico`, a macOS/Windows
desktop icon bundle) means exporting/rasterizing from `icon.svg`, never recomposing the mark.
No SVG rasterization tool was available in the environment this repo was scaffolded in
(checked: ImageMagick, Inkscape, `rsvg-convert`, `sharp`, `cairosvg` — none present); install one
of these as a dev dependency when a precise multi-resolution export is actually needed, rather
than approximating it by hand.

## Color Palette Is Derived From the Logo, Not Invented

Per the rule that "no branding decisions should be made without using the official logo," the
web app's Tailwind/shadcn theme tokens (`apps/web/src/index.css`) are a **true neutral**
black/white/gray scale matching the mark's ink (`#0b0b0b` / `#ffffff`), plus exactly **one**
brand accent color — `--brand-accent` (`#D85A30`, the logo's terracotta dot) — mapped to a
`brand.accent` Tailwind color. This replaced the arbitrary bluish-slate placeholder values from
infrastructure setup. There is no second "brand" color and no invented accent hue anywhere in
the palette; every color in the app traces back to a value that already exists in the official
SVG source.

## Design Reference Bar (extends Architecture §28 UX-01)

Architecture §28's locked reference bar — Apple, Notion, Linear, Stripe Dashboard — is extended
at this (non-locked) Development Specification layer with **Arc Browser** as an additional
inspiration: restrained chrome, generous whitespace, a single confident accent color used
sparingly against a near-monochrome base — which is exactly how the official logo itself is
composed (one neutral mark, one accent dot). This is additive implementation detail, not a
change to the locked Architecture's principles.

## What This Does _Not_ Mean Yet

This rule governs how Login, Sidebar, Dashboard, PDF Reports, etc. must be built **when they are
built** — it does not itself construct those screens now (they remain Phase 1+/Phase 5 work per
§4 below). What exists today: the canonical asset folder, the real favicon wired into
`apps/web/index.html`, and the brand-derived color tokens already in place so no future screen
starts from a wrong palette.

---

# UI GOVERNANCE & DESIGN SYSTEM COMPLIANCE (MANDATORY, added 2026-07-16)

**Branding work is approved.** From this point forward, every subsequent UI change — Phase 1
through Phase 6, and every version after — is bound by the following, without exception:

1. **Every new screen must automatically follow the established Nimikh Design System** —
   [`docs/DESIGN-SYSTEM.md`](docs/DESIGN-SYSTEM.md) is the living reference; a screen that
   deviates from it is a bug, not a style choice.
2. **No screen may introduce new colors, typography, spacing, icons, or UI patterns** unless
   they are added to the Design System first. The Design System changes; ad-hoc screens do not
   quietly drift from it.
3. **All future UI components must be reusable and built from the shared component library**
   (`apps/web/src/components/ui/`) — see "No AI-Generated UI" below.
4. **Visual consistency is maintained across the web application, exported PDFs, printed
   reports, and the future Android application** — one design language, four surfaces.
5. **No placeholder assets may be introduced anywhere in the project** — this extends the
   Branding rule above from "the logo" to everything visual: no Lorem Ipsum icons, no stock
   illustration filler, no "TODO: replace this" imagery ever committed.

## No AI-Generated UI

Every screen is composed from a small, shared set of reusable components — never a one-off,
freshly hand-built layout per screen. A screen is _assembled_, not _designed from scratch_:

```
Button  →  Card  →  Data Table  →  Input  →  Modal  →  Confirm Dialog  →
Stat Card  →  Timeline Card  →  Report Card
```

The same `Button` renders identically whether it's on the Login screen or a Reports export
dialog. The same `Card` frames a dashboard widget and a settings panel. When a screen needs
something the library doesn't yet have, the component is added to
`apps/web/src/components/ui/` (and documented in the Design System) **first** — then the screen
uses it. A screen never contains its own bespoke button, its own bespoke modal, or its own
bespoke color.

The foundational component set (Button, Card, Input, Label, Table, Dialog, Confirm Dialog,
Badge, Alert, Skeleton) and the first application-level composites built on top of it (Stat
Card, Timeline Item, Report Card) already exist in `apps/web/src/components/ui/` as of this
Development Specification revision — see Design System §"Component Reference" for the full,
current list. Phase 1+ screens are expected to compose from this set, extending it only when a
genuinely new pattern is needed.

## Design System Document

[`docs/DESIGN-SYSTEM.md`](docs/DESIGN-SYSTEM.md) is the authoritative, living reference for:
Color Palette · Typography · Icon Rules · Buttons · Cards · Tables · Forms · Modals · Alerts ·
Empty States · Loading States · PDF Design · Print Design · Dark Mode Rules · Mobile Rules. It
is updated in the same commit as any change to `apps/web/src/components/ui/` — the two are
never allowed to drift apart.

## Workflow Discipline From Here Forward

Architecture is locked (v4.0). Development Specification, Branding, and the Design System are
now all in place. **No new requirements are added while Phase 1 is in flight.** Anything that
comes up during Phase 1 that isn't already specified goes into the V2 roadmap (Architecture §30)
for later consideration, not into the current build. Phase 1 ends when its Acceptance Criteria
and Exit Test (§4 below) are met — not when a new idea feels urgent enough to justify a detour.

---

# IMPLEMENTATION METHODOLOGY: THE ELEVEN-STEP FEATURE PIPELINE (MANDATORY, added 2026-07-16)

**The database and accounting engine are always the source of truth.** Every feature, from
Phase 1 onward, is built as a complete vertical slice, in this exact order, never out of
sequence and never with a later step started before an earlier one is done and verified:

| #   | Step                    | What it means in this project                                                                                                                                                                                                                 |
| --- | ----------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | **Database Schema**     | The Prisma models for this feature, including any raw-SQL trigger the Architecture requires (§2.2)                                                                                                                                            |
| 2   | **Database Migration**  | Generated, reviewed, approved, only then applied (Migration Review Rule below) — against a real running PostgreSQL instance, never just an edited `schema.prisma`. Proven reversible (Rollback Test Requirement below)                        |
| 3   | **Database Tests**      | One dedicated suite per trigger (Per-Trigger Test Suite Rule below), directly against a live database — triggers can only be meaningfully verified this way, never by mocking. Seeding is self-verified (Seed Verification Requirement below) |
| 4   | **Service Layer**       | The one code path allowed to construct journal entries for this feature (Development Specification §2.1)                                                                                                                                      |
| 5   | **API**                 | The versioned Fastify endpoint(s), API-first (§2.3)                                                                                                                                                                                           |
| 6   | **API Tests**           | Integration tests hitting the real endpoint (Fastify `.inject()` at minimum; against a live DB where the feature touches money)                                                                                                               |
| 7   | **WebSocket Events**    | The domain event(s) this feature broadcasts (§2.4) — e.g. `equity.updated`                                                                                                                                                                    |
| 8   | **UI**                  | Built only from the existing component library (Design System) — never a bespoke layout, and never started before steps 1–7 are working                                                                                                       |
| 9   | **UI Tests**            | Component/interaction tests for the new screen(s)                                                                                                                                                                                             |
| 10  | **Manual Verification** | The feature actually exercised end-to-end by a human (or an equivalent scripted walkthrough), not just green CI                                                                                                                               |
| 11  | **Documentation**       | This Development Specification (schema/phase notes) and, if a new UI pattern was needed, the Design System — updated in the same unit of work, not deferred                                                                                   |

**Do not build the UI first.** A feature with a beautiful screen and no working database
trigger underneath it is not a feature — it's a mockup, and this project does not ship mockups.

## Migration Review Rule (added 2026-07-16)

No migration is ever blind-applied. Every migration goes through exactly this sequence:

```
Generated  →  Reviewed  →  Approved  →  Applied
```

- **Generated:** `prisma migrate dev --create-only` produces the migration SQL without applying
  it. Any hand-written trigger SQL (`prisma/triggers.sql`) is inserted into the generated file at
  this point.
- **Reviewed:** the full SQL is read and understood before anything runs against the database —
  every `CREATE`, every `ALTER`, every trigger, line by line.
- **Approved:** for a financial system, this means the founder has seen and approved it, not just
  that it compiles.
- **Applied:** only then does the migration run against the live database (`prisma migrate dev`
  without `--create-only`, or `prisma migrate deploy`).

## Rollback Test Requirement (added 2026-07-16)

Every migration is proven reversible before it's considered done — a financial system's schema
history is not a place to discover irreversibility after the fact:

```
Apply  →  Rollback  →  Apply Again
```

Prisma does not auto-generate down-migrations, so each migration that isn't purely additive
(anything with a `DROP`, a data transformation, or — as in Phase 1A's first migration — new
triggers) ships with a hand-written rollback script alongside it. The test: apply the migration
to a scratch database, run the rollback script, confirm the schema matches the pre-migration
state exactly (via `prisma migrate diff` between the two), then re-apply the forward migration
and confirm it succeeds cleanly a second time.

## Seed Verification Requirement (added 2026-07-16)

Seeding is never "ran it, looks fine." After every seed run, an automated verification step
queries the database back and reports each expected fact explicitly — and fails loudly if any
don't hold:

```
Founders          2
Chart of Accounts OK (count matches expected)
Policies          OK (count matches expected)
Fiscal Year       OK (current period exists, OPEN)
Money Accounts    OK (table reachable — count is founder-dependent, not asserted)
```

This lives in `prisma/seed.ts` itself (a `verifySeed()` step at the end of `main()`), not as a
separate manual step someone might skip.

## Implementation Rules (added 2026-07-16)

Five rules, applying to the schema from this point forward — implementation detail only, the
locked Architecture is unchanged:

1. **All primary keys use UUID v7.** Generated in application code
   (`apps/api/src/lib/id.ts`'s `generateId()`), not via Prisma's `@default(uuid(7))` — that schema
   syntax is accepted by `prisma validate`/`prisma generate` at the pinned Prisma version
   (5.22.0), but no actual v7 generation logic could be found in the generated client runtime.
   Rather than trust an unverifiable code path in a financial system, generation moved to a
   directly-testable function using the `uuid` package's `v7()`, empirically confirmed
   (`apps/api/test/id.test.ts`) to produce correctly-versioned (RFC 9562), time-sortable UUIDs —
   the reason for v7 over v4 in the first place is better B-tree index locality on every
   foreign-keyed insert. Every UUID column is also a genuine Postgres `UUID` type (`@db.Uuid`),
   not `TEXT` — caught while writing the trigger SQL, whose PL/pgSQL variables are typed `UUID`
   and would have hit a type mismatch against Prisma's default `TEXT` mapping.
2. **Every datetime is stored in UTC.** Every instant-in-time field is `@db.Timestamptz(3)`
   (Postgres `TIMESTAMP WITH TIME ZONE`), which Postgres always normalizes to and stores as UTC
   internally — a database-level guarantee, not an application convention a stray `new Date()`
   could violate. Calendar-date fields (`periodStart`, `periodEnd`, `entryDate`) stay `@db.Date`,
   which has no timezone concept to begin with.
3. **Every monetary amount uses Decimal only, never floating-point.** `journal_lines.debit`/
   `credit` already were `@db.Decimal(18,2)`. This rule surfaced a real gap: three Policy values
   (`expense_receipt_threshold`, `asset_capitalization_threshold`, `reserve_floor_amount`) are
   monetary amounts that were stored as native JSON numbers inside `Policy.value` (JSONB) — JSON
   numbers are IEEE754 doubles, exactly the float risk this rule exists to prevent. Fixed by
   storing those specific values as decimal-string literals (`"5000.00"`) inside the JSON, with
   the convention documented in `seed.ts`: any policy value representing money is a string,
   parsed as Decimal by consuming code, never read as a native number for arithmetic.
4. **Journal entries are immutable — UPDATE and DELETE are never allowed after posting.**
   Enforced at the database level by **Trigger 5** (below) — this was always the design principle
   (BR-02) and Triggers 1/2/3/4 already governed what a valid _insert_ looks like, but nothing
   previously stopped an UPDATE or DELETE statement from succeeding. That gap is closed now,
   before Step 2. Corrections are always a new REVERSAL entry.
5. **Every Journal Entry receives a sequential, human-readable reference number**
   (`JE-2026-000001`) via **Trigger 6** (below), backed by the new `ReferenceNumberCounter` table
   for gap-free, transactional numbering. The UUID stays the primary key; the reference number
   exists for founders, reports, exports, audit trails, and printed documents. Numbered by the
   year of actual posting (transaction time via `NOW()`), not the potentially-backdated business
   `entryDate`, so the sequence stays monotonic even when an entry is backdated within an open
   period.

## Trigger Numbering (added 2026-07-16, extended same day)

The six ledger integrity triggers (`apps/api/prisma/triggers.sql`) are numbered by **execution
order in the codebase**, which is deliberately different from how the Architecture's prose
refers to Triggers 1-3 in §7.2/§31 — the mapping is explicit here so the two numbering schemes
are never confused:

| Dev Spec / code (`trg_N_*`)                 | What it enforces                   | Architecture's own name                |
| ------------------------------------------- | ---------------------------------- | -------------------------------------- |
| **Trigger 1** — Journal Balance             | BR-01, debits == credits per entry | Unnumbered in Architecture §31's prose |
| **Trigger 2** — Equity Change Rule          | BR-24                              | Architecture's own **"Trigger 1"**     |
| **Trigger 3** — Two-Check Rule              | BR-19, BR-25                       | Architecture's own **"Trigger 2"**     |
| **Trigger 4** — Atomic Reversal             | BR-26                              | Architecture's own **"Trigger 3"**     |
| **Trigger 5** — Immutability                | BR-02                              | Unnumbered — implementation rule 4     |
| **Trigger 6** — Reference Number Assignment | Implementation rule 5              | Not in Architecture — new              |

Six, not three or four: Journal Balance and Immutability are pre-existing Architecture promises
(§31: "journal balance enforced at commit," "posted rows immutable at the trigger level") that
simply had no trigger implemented for them until now — implementing them isn't new scope,
numbering them is bookkeeping hygiene for future maintenance. Reference Number Assignment is a
genuinely new mechanism (implementation rule 5, 2026-07-16).

## Per-Trigger Test Suite Rule (added 2026-07-16)

**Every trigger has its own dedicated automated test file. Never two triggers verified in one
test.** Each suite covers four categories (Concurrency only where the trigger's logic actually
depends on concurrent access):

| Category        | What it means                                                                                                                                                                               |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Positive**    | The action that should succeed, succeeds, and the resulting state is exactly correct                                                                                                        |
| **Negative**    | The action that should be rejected, is rejected, with the right error                                                                                                                       |
| **Boundary**    | Exact-zero, exact-limit, and off-by-one-paisa cases — where floors and caps actually get tested for real                                                                                    |
| **Concurrency** | Two near-simultaneous conflicting actions — Trigger 3 (Two-Check Rule, a real race condition) and Trigger 6 (Reference Number, concurrent-insert numbering) need this; the other four don't |

A bug found later in "the Two-Check Rule" should point at one file, not require untangling which
of several co-mingled assertions actually failed.

## Docker-Ready Execution Sequence (added 2026-07-16)

Once Docker Desktop is confirmed installed and running, Phase 1A's Steps 2–3 execute in exactly
this order, each step's output checked before the next begins:

```
1. docker compose up -d postgres
2. Health check (container healthy, /api/v1/health/db reachable)
3. Migration (Migration Review Rule above — generate, review, approve, apply)
4. Prisma Client generation
5. Seed (+ Seed Verification Requirement above)
6. Trigger tests (Per-Trigger Test Suite Rule above — all six, Positive/Negative/Boundary/Concurrency)
7. API tests
8. Manual financial-scenario tests (Phase Completion Criteria below — the Architecture's own worked examples)
9. Commit
```

## Phase / Feature Completion Criteria

No feature, and no Phase, is considered done until all four of the following are true:

- **Working implementation** — all 11 steps above complete for that feature.
- **Passing automated tests** — database, API, and UI test layers all green.
- **Updated documentation** — this document (and the Design System, if applicable) reflects
  what was actually built, not what was planned.
- **Demonstration using realistic Nimikh financial scenarios** — the feature is exercised with
  the same worked examples already defined in the Architecture (e.g. §6.1's Maruf ৳100,000
  contribution/return, §7.1's ৳1,000,000 revenue / ৳200,000 expense allocation, §10.1's
  Capital-Return-capped-by-losses example) — never synthetic "foo/bar/test123" data. The
  Architecture's own worked examples are the test oracles; a feature isn't demonstrated until it
  reproduces them exactly.

---

# 1. DATABASE SCHEMA

**Engine:** PostgreSQL, single shared instance (Architecture §24 SEC-04 — hard constraint, do not build a sync/replica architecture). **ORM:** Prisma (see §2.2 for how database triggers are handled, since Prisma's schema file cannot author them directly).

## 1.1 Core Ledger

```
fiscal_periods        (id, period_start, period_end, status: open|locked, locked_by_founder_ids[])
accounts              (id, code, name, type: asset|liability|equity|revenue|expense|other,
                        founder_id nullable — set only for 31xx/32xx accounts)
journal_entries       (id, entry_type: revenue|expense|capital_contribution|capital_return|
                        profit_allocation|loss_allocation|formal_equity_adjustment|transfer|
                        asset_conversion|founder_loan|founder_loan_repayment|reversal,
                        entry_date, server_created_at [AT-07: server-assigned, never client],
                        created_by_founder_id, source_document_id nullable,
                        reversed_entry_id nullable, reversal_of_entry_id nullable)
journal_lines         (id, journal_entry_id, account_id, debit numeric, credit numeric,
                        money_location_id nullable, dimension refs: client_id, project_id,
                        service_line, founder_id, category_id)
```

**DB Trigger 1 — Equity Change Rule (Architecture BR-24, §31 Trigger 1):**

```sql
-- Pseudocode intent, not final DDL:
BEFORE INSERT ON journal_lines
  IF account.code IN ('3100','3110','3200','3210')
     AND journal_entry.entry_type NOT IN (
       'capital_contribution','capital_return',
       'profit_allocation','loss_allocation','formal_equity_adjustment')
  THEN RAISE EXCEPTION;
```

**DB Trigger 2 — Two-Check Rule / no-negative-balance (Architecture §7.6, BR-19):**
Runs inside a `SERIALIZABLE` transaction with `SELECT ... FOR UPDATE` row locks on every `money_accounts` row and every `31xx/32xx` account row referenced by the entry. Computes the running balance for the specific money_location and the specific equity/liability lane; rejects the entry if either would go negative. This is where Check 1 (equity/liability sufficiency) and Check 2 (cash sufficiency) both execute, atomically, before commit.

**DB Trigger 3 — Atomic reversal (Architecture BR-26):**
A `reversal` entry type must, in the same transaction, insert both the reversing lines for the original entry AND the reversing lines for any `profit_allocation`/`loss_allocation` entry that was generated from it (tracked via a `swept_by_entry_id` reference on the original entry). Application code must never call these as two separate commits.

**Rounding (Architecture AR-09):** the profit-allocation posting routine splits net P&L 50/50, rounds each share down to the nearest paisa, and posts any residual (0 or a fraction of a paisa in whole-paisa terms — max 1 paisa) to account 3300.

## 1.2 Parties & Engagements

```
clients (id, name, contact_info, payment_behavior_score, archived_at)
vendors (id, name, contact_info, archived_at)
engagements (id, client_id, pricing_model: milestone|tm|retainer, service_line, rate_card_version_id, archived_at)
projects (id, engagement_id, name, agreed_value, status, archived_at)
milestones (id, project_id, description, amount, status: pending|delivered|invoiced|paid, delivered_at)
rate_card_versions (id, role, hourly_rate, effective_from)
```

## 1.3 Revenue / AR (+ Client Due)

```
invoices (id, client_id, project_id nullable, milestone_id nullable, invoice_number,
          issue_date, due_date [BR-10: +15 days], amount, vat_flag, vat_amount, status, archived_at)
invoice_lines (id, invoice_id, description, amount)
receipts (id, invoice_id, amount, money_location_id, received_date, gateway_fee [BR-17])
credit_notes (id, invoice_id, amount, reason)

-- Client Due is a VIEW, not a table (Architecture §14.1, DU-02):
CREATE VIEW client_due AS
  SELECT project_id, agreed_value - SUM(all receipts to date, incl. advances) AS due
  -- advances are never a separate subtracted bucket (v4.0 clarification)
```

## 1.4 Expense / AP (+ Vendor Due)

```
bills (id, vendor_id, bill_date, amount, category_id, status: unpaid|paid, archived_at)
bill_lines (id, bill_id, description, amount)
payments (id, bill_id, amount, money_location_id, paid_date)
recurring_items (id, vendor_id nullable, name, category_id, amount, cycle, next_renewal_date,
                 money_location_id, owning_founder_id, archived_at) -- see §15 (Subscriptions)

-- Vendor Due is a VIEW:
CREATE VIEW vendor_due AS
  SELECT vendor_id, SUM(bill.amount) - SUM(payments.amount) AS due
```

## 1.5 Money & Reconciliation

```
money_accounts        (id, type: bank|wallet|cash, name, current_balance [derived/cached,
                        recomputed from journal_lines, never hand-edited], archived_at)
                        -- NOT the Fixed Asset register (Architecture §2.2 v4.0 clarification:
                        -- assets are structurally separate, see 1.6)
statement_imports      (id, money_account_id, period_start, period_end, imported_at, source: csv|manual)
statement_lines        (id, statement_import_id, date, description, amount, match_status)
reconciliation_matches (id, statement_line_id, journal_entry_id nullable, match_type:
                        matched|wrong_amount|wrong_date|duplicate|unknown_deposit|
                        unknown_withdrawal|outstanding, resolved_by_founder_id, resolved_at)
reconciliation_reports (id, money_account_id, period, opening_balance, closing_balance,
                        book_balance, difference, document_id, generated_at)
```

## 1.6 Founder Equity

```
founders            (id, name) -- exactly 2 rows, seeded at setup, never more
capital_events       (id, founder_id, type: contribution|return, amount, money_location_id,
                       journal_entry_id, event_date)
profit_loss_allocations (id, founder_id, amount [signed], source_journal_entry_id,
                       rounding_residual boolean, event_date) -- one row per founder per sweep
profit_withdrawals   (id, founder_id, amount, money_location_id, journal_entry_id, event_date)
founder_loans        (id, founder_id, amount, money_location_id, approved_by_founder_id,
                       journal_entry_id, status: outstanding|repaid, event_date)
equity_adjustments   (id, founder_id, target: capital|profit_share, amount, reason [mandatory],
                       approved_by_both: boolean, journal_entry_id, event_date)

-- Founder Equity Statement (Architecture §6.7) is a VIEW unioning the five tables above,
-- ordered by event_date, per founder.
```

## 1.7 Assets & Subscriptions

```
asset_register              (id, name, category, purchase_date, cost, status: in_use|idle|sold|disposed,
                              notes, journal_entry_id, archived_at)
asset_depreciation_schedules (id, asset_id, method: straight_line, monthly_amount, start_date,
                              end_date, auto_post: boolean [AS-04: true by default])
-- recurring_items table (1.4) doubles as the Subscription Register (§15); no separate table needed.
```

## 1.8 Budgets, Goals & Health

```
budgets                    (id, category_id, month, amount, archived_at)
goals                      (id, type: revenue|expense_limit|profit|savings, period, target_amount)
goal_progress_snapshots    (id, goal_id, as_of_date, actual_amount) -- cache, recomputable
financial_health_snapshots (id, as_of_date, score, factor_breakdown_json) -- cache, NEVER authoritative
                              -- (Architecture §31 v4.0: always recomputable fresh from the ledger)
insights_log               (id, insight_type, message, severity, generated_at, dismissed_at nullable,
                              trace_refs_json)
```

## 1.9 Governance & Cross-Cutting

```
confirmations   (id, action_type, requested_by_founder_id, confirmed_by_founder_id nullable,
                 status: pending|confirmed|declined, requested_at, resolved_at)
                 -- BR-09: no timeout/auto-approval; status stays 'pending' indefinitely until acted on
audit_events    (id, actor_founder_id, action, entity_type, entity_id, before_json, after_json,
                 server_timestamp [AT-07], prev_event_hash, this_event_hash)
documents       (id, file_checksum, type, counterparty, date, linked_entity_type, linked_entity_id,
                 uploader_founder_id, version_of_document_id nullable, archived_at)
tags            (id, name, archived_at)
entity_tags     (tag_id, entity_type, entity_id) -- polymorphic join; acknowledged tradeoff
                 -- (no DB-level FK across entity_type — acceptable at 2-user scale, documented here
                 -- so it is a conscious decision, not a future "fix")
policies        (key, value_json) -- reserve floor, thresholds, MFA settings, etc.
backups_log     (id, type, location, encrypted: true, verified_at nullable)
export_log      (id, export_type, scope, requested_by_founder_id, exported_at)
```

**Required indexes (performance, Architecture §31):**

- `journal_lines (account_id, entry_date)`
- `profit_loss_allocations / capital_events / profit_withdrawals (founder_id, event_date)`
- `statement_lines (money_account_id, amount, date)`
- `audit_events (entity_type, entity_id, server_timestamp)`

`archived_at` is present on every master-data table (DL-01) — no hard-DELETE statements anywhere in the application's data-access layer.

---

# 2. API & SERVICE LAYER APPROACH

## 2.1 Backend Architecture

- Fastify (Node.js + TypeScript) as the API server — chosen for low overhead, first-class TypeScript support, and a mature plugin ecosystem (`@fastify/websocket`, `@fastify/jwt`, `@fastify/multipart` for document uploads).
- All writes go through a **service layer** that owns posting logic (journal construction, trigger-relevant entry typing, dimension tagging) — no route handler, and no client, ever writes to Postgres directly.
- Every service-layer "post a transaction" call is wrapped in a single database transaction (serializable where balance checks are involved, per §1.1 Trigger 2) so partial writes never occur.
- Suggested service boundaries (not literal microservices — this is a single small app, a modular monolith): `LedgerService` (posting, reversal, trial balance), `EquityService` (contribution, return, allocation sweep, withdrawal, loan — the only code path allowed to touch 31xx/32xx accounts), `ReconciliationService`, `AssetService`, `SubscriptionService`, `BudgetGoalService`, `InsightsService`, `TimelineService` (read-only aggregator), `ExportService`, `BackupService`.
- Authentication: token-based (access + refresh token), MFA-gated (SEC-02) — token-based rather than cookie-only specifically so both the web app and a future Android client authenticate identically. Every mutating endpoint checks whether its action class requires dual confirmation (BR-07 action list) before executing.

## 2.2 Prisma & Database Triggers — a Real Implementation Note

Prisma's `schema.prisma` cannot author database triggers directly. Triggers 1–3 (Architecture §31 — the Equity Change Rule, the Two-Check Rule, atomic reversal) must be added as **raw SQL inside a Prisma migration** (run `prisma migrate dev --create-only`, then hand-write the trigger SQL into the generated migration file before applying it). This is a deliberate, one-time Phase 1 step — Prisma does not generate it automatically — and it must not be approximated only in application code, since the entire point of a database-level trigger, per the Architecture's own reasoning, is that it holds even if application code has a bug.

For the serializable-transaction requirement (Two-Check Rule, §7.6): every balance-check-then-post operation (withdrawals, expense payments, Capital Return, Founder Loan) must use `prisma.$transaction([...], { isolation: Prisma.TransactionIsolationLevel.Serializable })`. A route handler must never perform the balance check and the post as two separate Prisma calls — they are one atomic call, or the concurrency guarantee is fiction.

## 2.3 Serving Both the Web App and a Future Android App

- The API is versioned (e.g., `/api/v1/...`) and framework-agnostic in its response contracts — no HTML rendering, no web-only assumptions — so the same endpoints can serve an Android client without modification when it's built.
- **Building the Android app is not part of the Phase 1–6 roadmap below (§4)** — those phases build the backend and the React web app only. But because the API is designed API-first from Phase 1 onward, every endpoint added in Phases 1–6 is a hard design constraint against ever needing a backend change to add Android later — not an aspiration to revisit.

## 2.4 Real-Time Sync via WebSocket

- `@fastify/websocket` maintains a live connection per authenticated founder session (web today; web + Android once the mobile client exists).
- After any successful transaction commit (income, expense, transfer, contribution, withdrawal, reconciliation match, budget/goal update, etc.), the backend publishes a domain event (e.g., `transaction.posted`, `equity.updated`, `reconciliation.updated`, `insight.generated`) to both founders' currently-connected sessions.
- This is what makes "both founders see everything, always" (Architecture §1, BR-06) literal rather than aspirational — if Mohiuddin withdraws from one device, Maruf's dashboard updates within the same second, with no manual refresh.
- WebSocket events are **a signal to re-fetch or apply a data patch, never the source of truth themselves** — a client reconnecting after being offline always reconciles its state from a normal authenticated API call, never assumes it "caught up" purely from buffered WebSocket messages. This preserves the single-source-of-truth guarantee (Architecture §1, §31) even across an unreliable mobile connection.

---

# 3. UI SCREENS & COMPONENTS

Following Architecture §28's four-destination navigation:

## 3.1 Home

- Dashboard widget grid (§28.1): Money Snapshot, Company Timeline, Financial Health Score, Goals Progress, Budget Status, Renewals Due, Client Due, Vendor Due, Reconciliation Status, AI Insights Feed.
- Persistent quick-add (UX-03): Record Income, Record Expense, Move Money, Buy/Record Asset, Invest Capital, Withdraw Profit, Return Capital.
- Widget show/hide/reorder control, per founder (DW-01).

## 3.2 Money

- Money Location list with live balances (bank/wallet/cash) + Fixed Assets total, sourced from the separate Asset Register.
- Transfer action (Bank↔Cash↔Wallet).
- Bank Reconciliation workspace: statement upload/manual entry → matched/unmatched list → classification UI for unknowns (supporting any transaction type per v4.0 §12.2) → Reconciliation Report view.
- Subscription/Renewals list with countdown and one-tap "Mark as Renewed."
- Asset Register list (searchable by tag).

## 3.3 Equity

- Per-founder view: Capital Balance, Profit Share Balance, Loan Balance, "What I Actually Own."
- Two clearly separate action buttons: **Return My Capital** / **Withdraw My Profit** — each showing its own capped available amount (§10.1 formula) live, and a live cash-available number from the Two-Check Rule (§7.6), whichever is lower is the enforced limit.
- Inline microcopy distinguishing the two lanes for first-time users (audit F35, backlog item, cheap to include — see §8 below).
- Founder Loan action (gated, requires other founder's confirmation) with visible "pending your co-founder" state (BR-09).
- Founder Equity Statement report (date-range picker).

## 3.4 Reports

- P&L (trend, YoY, by service line/client), Balance-Sheet-equivalent Money Snapshot, Founder Equity Statement, Client/Vendor aging, Asset Register, Reconciliation archive, VAT summary, Budget vs. Actual, Goal attainment history, Financial Health trend.
- Every figure has a "Trace" affordance (AT-05).

## 3.5 Company Timeline

- Full-history scroll, plain-language entries, filters (founder/type/money-location/client-project/tag).
- **Sweep postings suppressed by default** (TL-08) — verify this explicitly in QA (see §5).

---

# 4. DEVELOPMENT PHASES

### Phase 1 — Ledger Foundation, Security Shell & Correct Founder Equity

Chart of accounts (3100/3110/3200/3210 split from day one) · journal engine with Trigger 1 (Equity Change Rule), Trigger 2 (Two-Check Rule, serializable + row-locked), Trigger 3 (atomic reversal) · rounding rule (AR-09) · two founder accounts with MFA, hash-chained + server-timestamped audit log · money locations · the four money-movement actions · Capital Contribution/Return with the capped-return formula (§10.1) · fixed 50/50 real-time Profit/Loss Allocation · Founder Loan mechanism · opening balances entry.

**Acceptance Criteria:**

- [ ] A journal entry with unbalanced debits/credits is rejected at the database layer.
- [ ] A `transfer` or `asset_conversion` entry that attempts to post to a 31xx/32xx account is rejected (Trigger 1 test).
- [ ] Two concurrent withdrawal requests against the same money location, together exceeding its balance, result in exactly one success and one rejection — never both succeeding (Trigger 2 concurrency test).
- [ ] A Capital Return request is capped correctly when Profit Share is negative — verify the exact worked example from Architecture §10.1 (Maruf: Capital ৳500,000, Profit Share −৳600,000 → Available Capital Return = ৳0).
- [ ] Reversing a swept expense/revenue entry reverses its equity-allocation line in the same transaction — no intermediate state is observable (Trigger 3 test).
- [ ] A profit split that doesn't divide evenly in paisa rounds down per founder and posts the residual to 3300.
- [ ] Every Phase 1 action is reachable only through a versioned API endpoint (no server-rendered-only logic); a WebSocket connection delivers a live `equity.updated` event to a second connected session when the first session posts a transaction.
      **Exit Test:** founders enter today's actual balances, and every subsequent income/expense/investment/withdrawal updates the right balance correctly and live, matching every worked example in Architecture §6–§7 exactly — including the ones that must _not_ move equity.

### Phase 2 — Money In/Out + Asset Register + Client/Vendor Due + Timeline

Clients, vendors, invoices (VAT tag, sequential numbering), receipts, bills, expenses with Asset-vs-Expense classification (EX-08) and receipt attachment, Documents Vault v1, Tags · Client Due / Vendor Due views · Company Timeline with sweep-suppression (TL-08).

**Acceptance Criteria:**

- [ ] A purchase categorized "Equipment" posts to the Asset Register regardless of amount (a ৳3,000 monitor and a ৳2,00,000 laptop both land correctly).
- [ ] Client Due never double-counts an advance against a later milestone payment (v4.0 clarification test).
- [ ] The Timeline shows the triggering transaction only — no separate "Profit Allocation" line appears for an ordinary invoice/expense (TL-08 visual QA check).
      **Exit Test:** a real month of Nimikh transactions runs through the system; founders scroll their own Timeline and recognize every entry, correctly labeled Capital vs. Profit where relevant, with no automatic-sweep clutter.

### Phase 3 — Bank Reconciliation Engine

Statement upload/manual entry, matching engine (§12.2 table), discrepancy classification workflow (supporting any transaction type, including equity events), reconciliation report generation, month-lock gating on reconciliation status (BR-16). Prior-period adjustment handling (AR-10) for corrections discovered after a lock.

**Acceptance Criteria:**

- [ ] A matched line, a wrong-amount line, a duplicate, an unknown deposit, and an outstanding item are all correctly classified in a single test import.
- [ ] A month cannot be locked while any tied account has an unresolved discrepancy.
- [ ] A correction discovered for an already-locked month posts in the current period, cross-referenced, without reopening the locked month.
      **Exit Test:** founders upload a real bank statement; the system correctly identifies matches and an unknown deposit, and produces a clean reconciliation report.

### Phase 4 — Engagements, Subscriptions & Budgets

Projects with milestones, budget-vs-actual, the 7-day unbilled-milestone nudge, retainer auto-drafting, client aging/payment-behavior scoring · Subscription Register with renewal reminders and auto-post on renewal · Budgets with live used/remaining · Asset depreciation auto-posting (AS-04).

**Acceptance Criteria:**

- [ ] A milestone marked delivered but not invoiced within 7 days triggers a nudge.
- [ ] A subscription's "Mark as Renewed" one-tap action correctly posts through the Two-Check Rule (fails gracefully if the money location can't cover it).
- [ ] A scheduled depreciation entry posts automatically on its due date without manual action.
      **Exit Test:** every active engagement has an honest project view; every recurring tool is registered and reminders fire correctly; a test budget tracks used/remaining accurately.

### Phase 5 — Goals, Financial Health, AI Insights & Founder-Grade Polish

Goals · Financial Health Score (weighted, always recomputed live, never trusting a stale snapshot) · rule-based AI Insights · full report suite · VAT summary · tax provision tracker · accountant export pack · customizable dashboard widgets · UI polish pass against §28's design bar.

**Acceptance Criteria:**

- [ ] Financial Health Score always matches a fresh recomputation from the ledger, never the cached snapshot value if they'd differ.
- [ ] AI Insight category-change triggers require both a percentage threshold _and_ a minimum absolute-amount floor (see backlog item, §8) before firing — no noisy insight from a ৳200→৳300 swing.
- [ ] Financial Health Score shows an inline factor breakdown by default, not hidden behind a tap (backlog item refinement, §8).
      **Exit Test:** the founders stop needing any spreadsheet; a first-time founder is productive within 5 minutes (UX-10).

### Phase 6 — Automation & Hardening

Backup automation with quarterly restore drills, security review, OCR receipt pre-fill, performance polish, and the deferred security hardening items from §8 (MFA recovery, session/device management, key-escrow redundancy, scheduled hash-chain verification).

**Acceptance Criteria:**

- [ ] A full restore drill passes and matches a trial balance.
- [ ] Hash-chain integrity verification runs on a schedule and alerts both founders on failure.
- [ ] A lost-MFA-device scenario can be recovered via the other founder's confirmation + backup codes.
      **Exit Test:** monthly bookkeeping/reconciliation effort under ~1 founder-hour; a full restore drill passes.

**Future Version work (Architecture §30) begins only after Phase 6, and only by explicit founder decision to expand scope again — as a new major version, per the lock.**

---

# 5. TESTING STRATEGY

- **Unit tests** on: journal balance enforcement, Trigger 1 (Equity Change Rule), Trigger 2 (Two-Check Rule + concurrency, using concurrent-request simulation), Trigger 3 (atomic reversal), rounding (AR-09), Capital Return cap formula (§10.1).
- **Regression tests** built directly from every worked example in the Architecture document (§6 Examples A/B, §7 Examples C/D/E/F, §10.1's Maruf worked example) — these examples are the specification; test against them literally.
- **Reconciliation test fixtures:** a set of sample bank statement CSVs covering each row in the §12.2 matching table (matched, wrong amount, wrong date, duplicate, unknown deposit, unknown withdrawal, outstanding, balance mismatch).
- **Concurrency tests:** simulate two simultaneous withdrawal requests against the same money location that would together overdraw it; verify exactly one succeeds.
- **UI regression:** verify the Timeline never displays a standalone sweep-posting line (TL-08) across a full month of mixed transaction types.

---

# 6. ACCEPTANCE & EXIT CRITERIA

Each phase's Acceptance Criteria (checkboxes above) must all pass before that phase's Exit Test is attempted. A phase is not "done" on schedule — it is done when its Exit Test passes with real (not synthetic) founder data wherever practical (Phases 1–3 in particular should be validated against actual current Nimikh balances and a real bank statement, not fabricated numbers).

---

# 7. PRE-PHASE-1 CONFIGURATION CHECKLIST

Concrete parameters the founders should supply before or during Phase 1 setup (these are configuration, not architecture — changing them later never requires a schema change):

| #   | Item                                                   | Default (used if not specified)                                             |
| --- | ------------------------------------------------------ | --------------------------------------------------------------------------- |
| 1   | Company Reserve floor — on/off, and amount if on       | Off                                                                         |
| 2   | Expense receipt threshold                              | ৳5,000                                                                      |
| 3   | Asset depreciation capitalization threshold            | ৳50,000                                                                     |
| 4   | Reconciliation date-tolerance window                   | ±3 days                                                                     |
| 5   | Financial Health Score factor weights                  | 30/25/20/15/10 (§18.2)                                                      |
| 6   | Starter tag list                                       | Marketing, Office, Urgent, Tax, Recurring, Subscription, Client, Internal   |
| 7   | Founder Loan interest policy                           | None (simple repayable balance)                                             |
| 8   | Deployment target (device/VPS, Tailscale setup)        | Self-hosted, founder-controlled, Tailscale-restricted                       |
| 9   | Bank(s) and mobile wallet(s) to configure at launch    | _Founders to list actual accounts_                                          |
| 10  | Initial Goals — Revenue/Expense/Profit/Savings targets | _Founders to state actual numbers_                                          |
| 11  | Initial Budget categories and limits                   | _Founders to state which categories, and limits_                            |
| 12  | AI Insight category-change threshold                   | ±15% _and_ minimum ৳2,000 absolute change (both required, per backlog item) |

---

# 8. DEFERRED / BACKLOG ITEMS (not required for architecture lock or Phase 1)

These were identified in the pre-lock audit as real and worth doing, but they are hardening/UX refinements that require no schema decision — each can be picked up in the phase noted (or sooner, at the founders' discretion) without ever reopening the Architecture:

| Item                                                                                | Why it's deferred                          | Target phase                           |
| ----------------------------------------------------------------------------------- | ------------------------------------------ | -------------------------------------- |
| MFA recovery process (backup codes + co-founder-approved reset)                     | Operational procedure, not a schema change | Phase 6                                |
| Session/device management screen (view + revoke active sessions)                    | Additive UI feature                        | Phase 6                                |
| Backup encryption key geographic/physical redundancy                                | Operational/logistics decision             | Phase 6                                |
| Scheduled automatic hash-chain verification (startup + weekly)                      | Ops job, no schema impact                  | Phase 6                                |
| AI Insight minimum absolute-amount floor (alongside % threshold)                    | Tuning parameter                           | Phase 5                                |
| Financial Health Score inline breakdown (not hidden behind a tap)                   | UI polish                                  | Phase 5                                |
| Withdrawal-lane inline microcopy for first-time founders                            | UI polish                                  | Phase 1 (cheap, include if convenient) |
| Reconciliation-backlog AI Insight trigger ("N months unreconciled")                 | New trigger row in an existing table       | Phase 5                                |
| Surfacing reconciliation classifications more prominently to the non-acting founder | UX tightening                              | Phase 3 (cheap, include if convenient) |
| `entity_tags` polymorphic join table — acknowledged referential-integrity tradeoff  | Documented, not a defect                   | N/A — no action planned                |

---

_End of Development Specification v1.0. This document evolves through Phase 1–6; the Architecture it implements does not._
