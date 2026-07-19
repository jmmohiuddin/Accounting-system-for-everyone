# NIMIKH FOS — VERSION 1 FEATURE COVERAGE

**Produced by founder directive (2026-07-19), before Release Candidate (RC1): a full documentation
reconciliation against the locked Architecture, the Development Specification, and the actual
implementation.** This file is the authoritative cross-reference between "what V1 was specified to
contain" (`NIMIKH-FOS-ARCHITECTURE.md`, locked v4.0) and "what has actually been built and
verified" as of this date. It does not replace PROJECT-ROADMAP.md (which tracks phase progress) or
PROJECT-STATUS.md (which tracks current state) — it exists to reconcile them with each other and
with reality, once, at this checkpoint.

Every row was verified against current source (`apps/api/prisma/schema.prisma`, `apps/api/src/services/`,
`apps/api/src/routes/`, `apps/web/src/pages/`) on 2026-07-19, not against memory of what was
planned.

---

## 1. Central Finding: Two Different "Phase 2" Definitions

Two documents use the term "Phase 2" for different scopes, and this is the single largest source
of documentation inconsistency found in this reconciliation:

- **`NIMIKH-FOS-DEVELOPMENT-SPECIFICATION.md` §4 / `PROJECT-ROADMAP.md`** define Phase 2 as:
  **"Money In/Out + Asset Register + Client/Vendor Due + Timeline."**
- **`PROJECT-STATUS.md` / `CHANGELOG.md`** (this session, 2026-07-18 through 2026-07-19) used
  "Phase 2 Module 1-7" to mean a founder-directed sequence of seven frontend business screens:
  **Dashboard, Journal Workspace, Money Accounts, Chart of Accounts, Timeline, Financial Reports,
  Founder Settings.**

These are not the same thing, and neither document ever said so explicitly. Reconciling them:

- The seven screens built (Dashboard, Journal, Timeline, Founder/Settings, Money Accounts, Reports,
  Chart of Accounts) are almost exactly the page set `PROJECT-ROADMAP.md` itself lists under
  **Phase 1E** ("Web (Dashboard, Journal, Timeline, Founder, Money Accounts, Reports...)"), which
  Phase 1E's actual delivery deliberately deferred ("platform, not business pages, per explicit
  founder scope" — see HANDOVER.md). "Phase 2 Module 1-7" is therefore best understood as **the
  business-screen buildout Phase 1E explicitly deferred**, executed immediately afterward.
- Of the Dev Spec's actual Phase 2 scope (Money In/Out + Asset Register + Client/Vendor Due +
  Timeline), two of four components are genuinely done — **Money In/Out** (the Transaction Engine
  has recorded Income/Expense/Transfer/Asset Conversion since Phase 1A; the Journal Workspace gave
  it a UI in Module 2) and **Timeline** (Module 5) — but the other two, **Asset Register** and
  **Client/Vendor Due**, have zero implementation anywhere: no `asset_register`, `clients`,
  `vendors`, `invoices`, or `bills` tables exist in `schema.prisma` (confirmed by direct read: the
  only tables are `HealthCheck`, `Founder`, `RefreshToken`, `Account`, `MoneyAccount`,
  `FiscalPeriod`, `Policy`, `ReferenceNumberCounter`, `JournalEntry`, `JournalLine`), no
  corresponding service or route exists, and the Dev Spec's own Phase 2 Acceptance Criteria remain
  unchecked (`- [ ]`) in `NIMIKH-FOS-DEVELOPMENT-SPECIFICATION.md` §4.

**Conclusion: Phase 2 (Dev Spec definition) is PARTIALLY complete, not "0% NOT STARTED" as
`PROJECT-ROADMAP.md` showed, and not "complete" as `PROJECT-STATUS.md`'s "Phase 2 Module 1-7 —
complete" framing could be misread to imply if read without this context.** §2 fixes
`PROJECT-ROADMAP.md`'s bar accordingly.

---

## 2. Outdated / Inconsistent Items Found

| Document                          | Item                                                                                       | Problem                                                                                                                                                                                                                                | Fix applied                                                                                                                                    |
| --------------------------------- | ------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| PROJECT-ROADMAP.md                | Phase 1 sub-phases 1C/1D/1E shown `[----------] 0% NOT STARTED`                            | Stale — HANDOVER.md and PROJECT-STATUS.md have shown all of 1A-1E complete since 2026-07-18                                                                                                                                            | Marked 1C/1D/1E 100% complete with commit refs; Phase 1 bar → 100%                                                                             |
| PROJECT-ROADMAP.md                | Phase 2 shown `[----------] 0% NOT STARTED`                                                | Two of four Phase-2 components (Money In/Out, Timeline) are done; only Asset Register + Client/Vendor Due remain                                                                                                                       | Marked Phase 2 partially complete with a component-level table                                                                                 |
| PROJECT-ROADMAP.md                | Milestones table: "Phase 1C (API) started — Pending", "Phase 1 Exit Test passed — Pending" | Both actually happened (1C done in `975959d`; Exit Test's own gate — API reachability + live WebSocket delivery — was satisfied once 1C+1D landed)                                                                                     | Both rows marked Done with dates/commits                                                                                                       |
| PROJECT-ROADMAP.md                | "Last Updated: 2026-07-17"                                                                 | One day before HANDOVER.md's 2026-07-18 update, and 10+ commits before this reconciliation                                                                                                                                             | Updated to 2026-07-19                                                                                                                          |
| HANDOVER.md                       | "Current Status" section, "Founder's Full Build Order"                                     | Predates this session's entire Phase 2 Module 1-7 body of work (last updated 2026-07-18, before Chart of Accounts through Founder Settings were built)                                                                                 | Added an update note pointing to PROJECT-STATUS.md as the live source, with a summary of what shipped since                                    |
| HANDOVER.md                       | "Last Updated: 2026-07-18"                                                                 | Same staleness                                                                                                                                                                                                                         | Updated to 2026-07-19                                                                                                                          |
| None (net-new gap, not a doc bug) | MFA (Architecture §24 SEC-02)                                                              | Never implemented — access tokens hardcode `mfaVerified: false` permanently (`apps/api/src/routes/auth.ts`); no TOTP code exists anywhere. Not previously flagged in any governance doc despite SEC-02 being in-scope for V1 security. | Logged in the matrix below (§3) — no prior doc claimed this was done, so nothing to correct, but it was previously undocumented as an open gap |

No **removed-from-scope** features were found — nothing that was once in the locked Architecture
has been struck from it. Every gap below is either **DEFERRED** (still V1 scope, not yet built) or
was **never in V1 scope to begin with** (Architecture §0.2 / §30 Future Version).

---

## 3. Feature Coverage Matrix

Classification legend: **COMPLETE** (built, tested, live-verified) · **PARTIAL** (some of the
feature exists, some doesn't) · **DEFERRED** (in V1's locked scope, not yet built) · **REMOVED**
(was in scope, explicitly cut — none found) · **OUT OF SCOPE** (never part of V1; Architecture
§0.2/§30 Future Version).

Organized by the Architecture's own §3 module structure (M1-M14 + cross-cutting concerns), which
is the actual "originally planned feature list."

| #   | Module (Architecture §3)                                                                        | Status       | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| --- | ----------------------------------------------------------------------------------------------- | ------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1  | Ledger Engine (double-entry, immutable journal, 6 triggers, Balance/Equity/Transaction Engines) | **COMPLETE** | Phase 1A, frozen `v1.0.0-phase-1a`; 205 live DB tests                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| M2  | Money & Reconciliation                                                                          | **PARTIAL**  | Money Accounts (CRUD, archive, detail) complete (Module 3). Bank Reconciliation Engine (§12 — statement import, auto-match, manual match, reconciliation reports) has zero implementation: no `statement_imports`/`statement_lines`/`reconciliation_matches`/`reconciliation_reports` tables                                                                                                                                                                                                                                                  |
| M3  | Revenue, Clients & Client Due                                                                   | **PARTIAL**  | Income recording complete (Transaction Engine + Journal Workspace). Clients & Client Due (§14.1 — aging, outstanding balances, invoices) not built: no `clients` or `invoices` tables                                                                                                                                                                                                                                                                                                                                                         |
| M4  | Expenses, Vendors & Vendor Due                                                                  | **PARTIAL**  | Expense recording complete. Vendors & Vendor Due (§14.2 — aging, bills) not built: no `vendors` or `bills` tables                                                                                                                                                                                                                                                                                                                                                                                                                             |
| M5  | Founder Equity (Capital + Profit)                                                               | **COMPLETE** | Equity Engine (Capital Contribution/Return, Profit Withdrawal, 50/50 P&L Allocation sweep, AR-09 rounding); Founder Equity Statement report; Founder Equity dashboard widget; Founder Settings equity summary                                                                                                                                                                                                                                                                                                                                 |
| M6  | Projects & Engagements                                                                          | **DEFERRED** | No `engagements`, `projects`, or `milestones` tables; no service, no route, no UI                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| M7  | Company Asset Register                                                                          | **DEFERRED** | No `asset_register` or `asset_depreciation_schedules` tables. Fixed Assets exists only as a single flat Chart-of-Accounts code (1500), not a register                                                                                                                                                                                                                                                                                                                                                                                         |
| M8  | Subscriptions & Renewals                                                                        | **PARTIAL**  | A thin Business-Layer payment wrapper exists (labels a payment as a subscription payment, posts through `recordExpense` — zero duplicated logic). No `recurring_items` table, no renewal register, no renewal-due reminders                                                                                                                                                                                                                                                                                                                   |
| M9  | Budgets & Goals                                                                                 | **DEFERRED** | No `budgets`, `goals`, or `goal_progress_snapshots` tables; no service, no route, no UI                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| M10 | Financial Health & AI Insights                                                                  | **DEFERRED** | No `financial_health_snapshots` or `insights_log` tables; no service, no route, no UI                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| M11 | Company Timeline                                                                                | **COMPLETE** | Full filterable/paginated feed (Module 5), realtime cross-tab verified                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| M12 | Reports                                                                                         | **PARTIAL**  | Trial Balance + Founder Equity Statement complete (Module 6). Architecture §26's remaining list — P&L (trend/YoY), P&L by service line/client, project budget-vs-actual, Asset Register report, reconciliation archive, VAT summary, tax provision tracker, budget vs. actual, goal attainment history, Financial Health trend — none built (each depends on a module above that doesn't exist yet)                                                                                                                                           |
| M13 | Documents Vault                                                                                 | **DEFERRED** | No `documents` table; no upload/storage/linking anywhere                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| M14 | Tax (simple, domestic)                                                                          | **DEFERRED** | No VAT/tax computation, tracking, or reporting anywhere                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| —   | Audit Trail (cross-cutting, §22)                                                                | **PARTIAL**  | Server-side structured audit logging exists (`apps/api/src/plugins/audit-log.ts`) and is genuinely useful, but is not what §22 specifies: no hash-chain (AT-02), no query API, no Trace UI affordance (AT-05). Timeline (M11) is a related but distinct user-facing activity feed — it is not a substitute for §22's tamper-evident audit trail                                                                                                                                                                                               |
| —   | Tags (cross-cutting, §20)                                                                       | **DEFERRED** | No `tags` or `entity_tags` tables; the Architecture explicitly ties Asset Register search (§13.5) and Timeline filtering to Tags, so this blocks parts of M7/M11's full spec too                                                                                                                                                                                                                                                                                                                                                              |
| —   | Soft-Delete / Archive (cross-cutting, DL-01)                                                    | **COMPLETE** | Money Account archive is the live implementation of the DL-01 pattern; the pattern is generic and ready to reuse once other archivable entities (clients, vendors, assets, etc.) exist                                                                                                                                                                                                                                                                                                                                                        |
| —   | Security Shell (cross-cutting, §24)                                                             | **PARTIAL**  | Argon2id password hashing, JWT access tokens, refresh-token rotation with replay defense, `requireFounder` authorization — all complete and live-verified. **MFA/TOTP (SEC-02) was never implemented** — `mfaVerified` is permanently hardcoded `false` in every issued token (`apps/api/src/routes/auth.ts`); no TOTP enrollment or verification code exists anywhere in the codebase                                                                                                                                                        |
| —   | Backup Engine (cross-cutting, §29)                                                              | **DEFERRED** | No automated backup/restore drill exists; Docker Compose provisions Postgres but nothing schedules or verifies backups                                                                                                                                                                                                                                                                                                                                                                                                                        |
| —   | Two-Check Rule Enforcement (§7.6, cross-cutting)                                                | **COMPLETE** | Enforced at the DB trigger level (Trigger 2), proven by live scenario tests                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| —   | Export Strategy / Accountant Pack (§25, XP-01)                                                  | **PARTIAL**  | Plain CSV export exists for Trial Balance and Founder Equity Statement (Module 6) — presentation-only, zero calculation. The XP-01 "one-click branded accountant pack" (multi-report bundle, formatted for handoff) does not exist                                                                                                                                                                                                                                                                                                            |
| —   | Dashboard Widgets (§28.1 — 10 named widgets)                                                    | **PARTIAL**  | Of the 10 officially named widgets (Money Snapshot · Company Timeline · Financial Health Score · Goals Progress · Budget Status · Renewals Due · Client Due · Vendor Due · Reconciliation Status · AI Insights Feed), **2 are built**: Money Snapshot, Company Timeline (as "Recent Activity"). The other 8 all depend on modules classified DEFERRED above. Two additional, compliant widgets were built beyond the named list — Founder Equity and Runway — both are views over already-described modules (§6, §11 CF-02), satisfying DW-02 |
| —   | Rollback Verification (Phase 1A technical debt)                                                 | **DEFERRED** | Apply → rollback → reapply was never performed against the live migration; tracked since the Phase 1A freeze in `PHASE-1A-RELEASE.md`'s "Technical Debt" section, not newly found here                                                                                                                                                                                                                                                                                                                                                        |

**Out of V1 scope entirely** (Architecture §0.2 / §30 Future Version — correctly never attempted,
not a gap): multi-entity/holding-company accounting, ERQ tracking, foreign currency/FX engine, USD
payroll, international compliance/banking/tax, global payment gateways beyond BDT-domestic rails.

---

## 4. Version 1 Feature Checklist

### What Version 1 contains (built, tested, live-verified)

- **Core ledger**: double-entry journal, 6 enforced DB triggers, immutable entries (reversal-only
  correction), no stored balance columns — every figure computed live.
- **Founder Equity**: Capital Contribution/Return, Profit Withdrawal, 50/50 Profit/Loss Allocation
  with AR-09 rounding, Two-Check Rule (equity + cash) enforced at the trigger level.
- **Money In/Out**: Income, Expense, Transfer, Asset Conversion posting, plus Subscription/Vendor/
  Client payment labels as thin wrappers over the same posting path.
- **Money Accounts**: create, rename, archive (soft-delete), per-account activity and Timeline.
- **Chart of Accounts**: read-only browse, per-account Trial Balance figures, deep links to Journal.
- **Journal Workspace**: full posting UI for every backend workflow, list/detail/reversal, all
  backend rejections surfaced verbatim.
- **Company Timeline**: filterable, paginated, plain-language audit feed with cross-references to
  Journal/Founder/Money Account, realtime via WebSocket invalidation.
- **Financial Reports**: Trial Balance (Balanced/Not-Balanced verdict, backend-verbatim totals),
  Founder Equity Statement (running-balance ledger per founder) — both exportable (CSV) and
  printable, zero calculation in React.
- **Founder Settings**: profile + equity summary for the signed-in founder, honest CLI-only
  password note, sign-out.
- **Dashboard**: Money Snapshot, Founder Equity, Runway, Recent Activity (Timeline) widgets.
- **Platform**: Argon2id auth, JWT + refresh-token rotation with replay defense, WebSocket
  invalidation-only realtime, TanStack Query cache layer, full Design System component library,
  light/dark mode, responsive down to 375px, keyboard-navigable.

### What was intentionally deferred (in V1's locked Architecture scope, not yet built)

Everything marked **DEFERRED** or the not-built half of a **PARTIAL** row in §3 above:

- Bank Reconciliation Engine (statement import, auto/manual matching, reconciliation reports)
- Company Asset Register (register, classification, optional depreciation)
- Client Due / Vendor Due (invoices, bills, aging)
- Projects & Engagements
- Subscriptions & Renewals (register + renewal-due reminders — beyond the existing payment label)
- Budgets & Goals
- Financial Health Score & AI Insights Engine
- Documents Vault
- Tax (VAT/domestic tax tracking)
- Tags
- Full Audit Trail hash-chain (AT-02) and Trace affordance (AT-05); query API
- Backup Engine (automated backup/restore)
- MFA/TOTP (SEC-02)
- Branded accountant export pack (XP-01)
- Remaining Reports (P&L, VAT summary, tax provision tracker, budget vs. actual, goal attainment
  history, Financial Health trend, Asset Register report, reconciliation archive)
- 8 of the 10 named Dashboard widgets (Financial Health Score, Goals Progress, Budget Status,
  Renewals Due, Client Due, Vendor Due, Reconciliation Status, AI Insights Feed)
- Rollback Verification test (Phase 1A technical debt, carried forward)

None of this is scope creep or a new idea — every item above is already specified in the locked
Architecture (§12-§25, §28.1) and already has a home in the Dev Spec's Phase 2-6 plan. It simply
has not been built yet.

### What is reserved for Version 1.1+ / a future major version

- **V1.1+ candidate** (still inside V1's own locked Architecture, i.e. natural continuation, not a
  scope change): every item in the "intentionally deferred" list above. These are the Dev Spec's
  own Phase 2 (remainder)–Phase 6.
- **Future major version (V2+), never V1.1** (Architecture §30 — requires reopening the locked
  Architecture, a decision only the founders can make): multi-entity/holding-company accounting,
  ERQ tracking, foreign currency/FX, USD payroll, international compliance/banking/tax, global
  payment gateways.

---

## 5. Is the project Feature Complete for Version 1?

**No — not against the Architecture's full locked V1 scope.** The core ledger, founder equity
engine, and the seven business screens built this session are complete, tested (504/504 passing),
and live-verified — genuinely production-quality for what they cover. But the locked Architecture's
V1 definition (§0.1-§0.2) includes Bank Reconciliation, Asset Register, Client/Vendor Due,
Subscriptions & Renewals, Budgets, Goals, Financial Health Score, AI Insights, Documents Vault,
Tax, Tags, MFA, and 8 of 10 named dashboard widgets — none of which exist yet. The Dev Spec's own
Phase 2 Acceptance Criteria (§4) remain unchecked for exactly this reason.

**What has shipped is better described as a complete, correct Core Ledger + Reporting product** —
a real subset of V1, not all of it. Whether to (a) continue building the remaining Architecture
scope before calling V1 done, or (b) formally ratify a narrower V1 cut (the way "V1 scope cut to
Bangladesh-only, single-entity, single-currency" was ratified as an explicit decision on
2026-07-15 — see `DECISIONS.md`) is a founder decision, not one this reconciliation makes
unilaterally. This document exists so that decision can be made with an accurate picture rather
than a stale roadmap.

---

**Last Updated:** 2026-07-19
