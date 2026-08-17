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

> ## ⚠ Correction — 2026-08-17 (roadmap item 0.10, audit finding AUD-70)
>
> **This document was materially stale and its headline conclusion was wrong.** Between 2026-07-19
> and 2026-08-11, fourteen V1 roadmap items shipped and were live-verified, and **this file — the
> project's own authoritative "what is actually built" cross-reference — was never updated.** It
> went on listing as not-built: bank reconciliation, asset register, client due, vendor due,
> subscriptions, budgets, documents vault, tags, the audit-trail hash chain and Trace, MFA/TOTP,
> the backup engine, and the P&L and VAT reports. All of those exist in code and are live-verified.
> A file whose entire purpose is to be the accurate picture had become the least accurate document
> in the repository. That is the defect being recorded here, not the individual rows.
>
> **How this correction is applied.** §1 and §2 are left exactly as written — they are a dated
> reconciliation of a real disagreement and remain historically accurate for 2026-07-19; do not
> read them as current. §3's matrix is corrected **in place**, with each superseded classification
> struck through rather than deleted (`~~DEFERRED~~ → **COMPLETE**`), per this project's convention
> of recording supersession. §4 and §5 are rewritten, because a checklist and a conclusion have no
> value as history once they are false.
>
> **Two claims in the audit finding are themselves wrong, and are corrected rather than copied:**
>
> 1. AUD-70 says "**eight of ten dashboard widgets**" now exist. **They do not.** Of the eight
>    named widgets that were missing on 2026-07-19, **three** were built — Renewals Due, Client
>    Due, Vendor Due. Five are still missing: Financial Health Score, Goals Progress, Budget
>    Status, Reconciliation Status, AI Insights Feed. The named-widget count went 2/10 → **5/10**.
>    See §3's Dashboard Widgets row.
> 2. AUD-70's list implies the deferred set is now empty. It is not. **Goals, Financial Health
>    Score, AI Insights, Projects/Engagements/Milestones, and the XP-01 accountant pack have no
>    implementation at all** — verified by direct search on 2026-08-17, not assumed. Budgets and
>    Tax are partial, not complete.
>
> Verified 2026-08-17 against `apps/api/prisma/schema.prisma` (35 models), the 17 applied
> migrations, `apps/api/src/services/` (28 directories), `apps/api/src/routes/` (24 files),
> `apps/web/src/pages/`, and a live `npm run audit:db` run at 05:52 UTC — **11 passed, 1 warning,
> 0 failed** across 9 ledger checks and 3 audit-chain checks.
>
> **Counts in this document are timestamped, not permanent.** They were taken on 2026-08-17 between
> 05:42 and 06:10 UTC, while integrity work was actively landing in this repository — a ninth ledger
> check (INV-14), a tenth trigger (fiscal period lock, P0009) and a seventeenth migration all
> arrived during that window. Re-derive from `pg_trigger`, `_prisma_migrations` and
> `runLedgerVerification`'s own array before relying on a number here. That instruction is itself
> part of the fix: the drift these corrections repair happened because counts were copied forward
> rather than re-derived.

---

## 1. Central Finding: Two Different "Phase 2" Definitions

_Historical, as written 2026-07-19. The naming ambiguity it resolves is still real and still worth
reading; its factual claims about what is unbuilt (no `clients`/`vendors`/`invoices`/`bills`/
`asset_register` tables) were true then and are false now — all of those exist. See §3._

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

_Historical, as written 2026-07-19 — a record of what that reconciliation fixed, not a live list.
The irony is on the record: the row below that criticises `PROJECT-ROADMAP.md` for a stale
"Last Updated" is in a file that then carried a stale "Last Updated: 2026-07-19" for four weeks._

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

**Reading the Status column after the 2026-08-17 correction:** `~~OLD~~ → **NEW**` means the
2026-07-19 classification on the left was superseded on 2026-08-17 by the one on the right. The
struck-through value is kept deliberately — the point of this table is now as much "what drifted"
as "what exists." Rows marked "(unchanged)" were re-verified on 2026-08-17 and are still accurate,
which matters most for the ones still not built: nobody should have to re-derive that Goals and AI
Insights are genuinely absent.

| #   | Module (Architecture §3)                                                                                                                               | Status                                                   | Evidence                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M1  | Ledger Engine (double-entry, immutable journal, ~~6 triggers~~ **10 numbered triggers / 11 `pg_trigger` objects**, Balance/Equity/Transaction Engines) | **COMPLETE**                                             | Phase 1A, frozen `v1.0.0-phase-1a`; 205 live DB tests. **Updated 2026-08-17:** all trigger objects confirmed present and enabled by direct `pg_trigger` query, resolving the long-open question of whether the staged trigger SQL was ever applied (AUD-02 / TR-DB-02) — it was, via the migrations, not via `prisma/triggers.sql`. Each raises its own ERRCODE (P0001-P0009), now mapped structurally rather than by message substring (TR-DB-01, `apps/api/src/errors/LedgerErrors.ts`). A real defect was found and fixed at the same time: Prisma does not throw when a DEFERRED trigger rejects at COMMIT, so all nine Units of Work now force the check inside the transaction (`repositories/shared/serializable-write.ts`). INV-03 (system-wide debits = credits) is now asserted by the verification engine, which had a `computeSystemWideTotals` that was never called |
| M2  | Money & Reconciliation                                                                                                                                 | ~~PARTIAL~~ → **COMPLETE**                               | **Corrected 2026-08-17.** Bank Reconciliation Engine shipped and was live-verified 2026-07-23 (`7941561`, fix `5178ef5`). Migration `20260721120000_bank_reconciliation_engine` creates all four tables the old cell said did not exist — `StatementImport`, `StatementLine`, `ReconciliationMatch`, `ReconciliationReport`. `apps/api/src/services/reconciliation-service/`, `apps/api/src/routes/reconciliation.ts` (statement import, per-match confirm / resolve-duplicate / investigate / accept-correction, report, complete, reopen), `apps/web/src/pages/reconciliation-page.tsx`, `reconciliation-workspace-page.tsx`, `reconciliation-report-page.tsx`                                                                                                                                                                                                                  |
| M3  | Revenue, Clients & Client Due                                                                                                                          | ~~PARTIAL~~ → **COMPLETE**                               | **Corrected 2026-08-17.** Migration `20260723020303_client_due_engine` creates `Client`, `Invoice`, `InvoiceLine`, `Receipt`, `InvoiceNumberCounter` (+ Trigger 8, invoice-number assignment). `apps/api/src/services/client-due-service/`, `apps/api/src/routes/client-due.ts`, `apps/web/src/pages/clients-page.tsx`, `client-detail-page.tsx`, `invoice-detail-page.tsx`. Client aging/outstanding balances also drive the Client Due dashboard widget                                                                                                                                                                                                                                                                                                                                                                                                                         |
| M4  | Expenses, Vendors & Vendor Due                                                                                                                         | ~~PARTIAL~~ → **COMPLETE**                               | **Corrected 2026-08-17.** Migration `20260723042248_vendor_due_engine` creates `Vendor`, `Bill`, `BillLine`, `Payment`, `BillNumberCounter` (+ Trigger 9). `apps/api/src/services/vendor-due-service/`, `apps/api/src/routes/vendor-due.ts`, `apps/web/src/pages/vendors-page.tsx`, `vendor-detail-page.tsx`, `bill-detail-page.tsx`. Office Expense is a further path added 2026-08-10 (`7637128`, `office-expense-service/`, `routes/office-expenses.ts`)                                                                                                                                                                                                                                                                                                                                                                                                                       |
| M5  | Founder Equity (Capital + Profit)                                                                                                                      | **COMPLETE**                                             | Equity Engine (Capital Contribution/Return, Profit Withdrawal, 50/50 P&L Allocation sweep, AR-09 rounding); Founder Equity Statement report; Founder Equity dashboard widget; Founder Settings equity summary. **Updated 2026-08-17:** the two-founder assumption is now a _policy_, not a schema constraint — `Account.systemRole` plus the `accounts_system_role_per_owner_key` partial unique index make a third owner's capital account representable (`20260817052708_semantic_account_roles`, closing AUD-27's hard-coded account codes). Stated precisely: **unblocked but unverified.** `ledger-verification.ts:295` still asserts exactly 2 founders per SEC-01, and no test adds a third                                                                                                                                                                                |
| M6  | Projects & Engagements                                                                                                                                 | **DEFERRED** (unchanged) — but see note                  | **Re-verified 2026-08-17: still no `engagements`, `projects`, `milestones` or rate-card models** (direct schema search returns zero). A _partial_ neighbour now exists that this row must not be confused with: `Deal` (`20260809164951_client_management_business_ops`, live-verified 2026-08-10 `7637128`, `services/deal-service/`, `routes/deals.ts`, `apps/web/src/pages/deal-detail-page.tsx`) records a client engagement's value, dates, terms and deliverables and supports complete/archive. It is not §15's project-and-milestone structure and carries no budget-vs-actual or rate cards. Classify M6 as **PARTIAL at most, and unverified against §15's spec** — do not mark it complete on the strength of `Deal`                                                                                                                                                   |
| M7  | Company Asset Register                                                                                                                                 | ~~DEFERRED~~ → **COMPLETE**                              | **Corrected 2026-08-17.** Migration `20260727174242_asset_register` creates `Asset`. `apps/api/src/services/asset-register-service/`, `apps/api/src/routes/asset-register.ts` (list, create, read, update, archive, **dispose**), `apps/web/src/pages/assets-page.tsx`, `asset-detail-page.tsx`. Live-verified 2026-07-27 (`66b2264`). Depreciation _schedules_ remain unbuilt — the `DEPRECIATION_EXPENSE` and `ACCUMULATED_DEPRECIATION` account roles are bound but nothing computes a schedule (see §4)                                                                                                                                                                                                                                                                                                                                                                       |
| M8  | Subscriptions & Renewals                                                                                                                               | ~~PARTIAL~~ → **COMPLETE**                               | **Corrected 2026-08-17.** Migration `20260730024130_subscriptions_register` creates `RecurringItem` and `RecurringItemRenewal` — the register the old cell said did not exist. `apps/api/src/services/subscription-service/`, `apps/api/src/routes/subscriptions.ts`, `apps/web/src/pages/subscriptions-page.tsx`, `subscription-detail-page.tsx`, and the Renewals Due dashboard widget with a configurable reminder window. Live-verified 2026-07-30 (`418ac94`)                                                                                                                                                                                                                                                                                                                                                                                                                |
| M9  | Budgets & Goals                                                                                                                                        | ~~DEFERRED~~ → **PARTIAL**                               | **Corrected 2026-08-17 — half of this row, not all of it.** Budgets exist: migration `20260809190816_budgets` creates `Budget`; `apps/api/src/services/budget-service/`, `apps/api/src/routes/budgets.ts` (CRUD + archive), `apps/web/src/pages/budgets-page.tsx`; live-verified 2026-08-10 (`320a1ba`). **Goals do not** — no `goals` or `goal_progress_snapshots` model, no service, no route, no UI. And Budgets today is a _register_, not budget-vs-actual: `budget-service/` contains no spend, actual or variance computation, so there is no Budget Status widget and no budget-vs-actual report                                                                                                                                                                                                                                                                          |
| M10 | Financial Health & AI Insights                                                                                                                         | **DEFERRED** (unchanged)                                 | **Re-verified 2026-08-17 — genuinely still absent.** No `financial_health_snapshots` or `insights_log` model, no service, no route, no UI. Direct search for `FinancialHealth`/`insights_log` across `apps/api/src` and the schema returns zero hits. Called out explicitly because AUD-70's framing could be read as implying the deferred list is now empty                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| M11 | Company Timeline                                                                                                                                       | **COMPLETE**                                             | Full filterable/paginated feed (Module 5), realtime cross-tab verified                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| M12 | Reports                                                                                                                                                | **PARTIAL** (unchanged classification, contents changed) | **Corrected 2026-08-17.** Four reports now exist at `apps/api/src/routes/reports.ts`: Trial Balance, Founder Equity Statement, **Profit & Loss** (`/reports/profit-and-loss`, live-verified 2026-07-29 `84cfb53`) and **VAT Summary** (`/reports/vat-summary`, live-verified 2026-08-10 `ebc284a`), with `profit-and-loss-report-page.tsx` and `vat-summary-report-page.tsx`. A per-import reconciliation report also exists (`/reconciliation/statement-imports/:id/report`). **Still unbuilt:** P&L by service line/client, project budget-vs-actual, Asset Register report, budget vs. actual, goal attainment history, Financial Health trend, tax provision tracker                                                                                                                                                                                                          |
| M13 | Documents Vault                                                                                                                                        | ~~DEFERRED~~ → **COMPLETE**                              | **Corrected 2026-08-17.** Migration `20260810141419_documents_vault` creates `Document`. `apps/api/src/services/document-service/`, `apps/api/src/routes/documents.ts`, multipart upload via `@fastify/multipart`. Live-verified 2026-08-10 (`2ac2e54`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| M14 | Tax (simple, domestic)                                                                                                                                 | ~~DEFERRED~~ → **PARTIAL**                               | **Corrected 2026-08-17.** VAT is tracked and reported: the `TAX_PAYABLE` role is bound to account 2300 VAT Payable, `client-due.service.ts` posts to it, and the VAT Summary report (`/reports/vat-summary`) presents it. Live-verified 2026-08-10 (`ebc284a`). **Corporate tax provision is not built** — account 2400 exists but nothing posts to it and it is deliberately left without a semantic role; income-tax computation is out of the core by decision (see `20260817052708_semantic_account_roles`). No tax provision tracker                                                                                                                                                                                                                                                                                                                                         |
| —   | Audit Trail (cross-cutting, §22)                                                                                                                       | ~~PARTIAL~~ → **COMPLETE**                               | **Corrected 2026-08-17.** All three gaps the old cell named are closed. Hash chain (AT-02): migration `20260720124815_audit_trail_hash_chain` creates `AuditEvent` with `sequence`/`hash`/`prevHash` and **Trigger 7**, which blocks UPDATE/DELETE outright (ERRCODE P0008). Query API and **Trace** (AT-05): `apps/api/src/routes/audit-events.ts`, including `GET /audit-events/trace/:entityType/:entityId`; UI at `apps/web/src/pages/audit-trail-page.tsx`. Independent verification: `apps/api/src/verification/audit-trail-verification.ts` + `npm run verify:audit-trail`, run nightly. Live on 2026-08-17: 776 rows, sequence 1-776, no gaps, chain unbroken, every hash recomputes. Live-verified 2026-07-20 (`0902274`)                                                                                                                                                |
| —   | Tags (cross-cutting, §20)                                                                                                                              | ~~DEFERRED~~ → **COMPLETE**                              | **Corrected 2026-08-17.** Migration `20260719225149_phase2_tags` creates `Tag` and `EntityTag`. `apps/api/src/services/tag-service/`, `apps/api/src/routes/tags.ts`, `apps/web/src/pages/tags-page.tsx`. Live-verified 2026-07-19 (`8f9f54b`). Note the accepted trade-off recorded in `KNOWN-ISSUES.md`: the polymorphic join table carries no database foreign key, because a generic entity-type/entity-id pair cannot                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| —   | Soft-Delete / Archive (cross-cutting, DL-01)                                                                                                           | **COMPLETE**                                             | Money Account archive is the live implementation of the DL-01 pattern; the pattern is generic and ready to reuse once other archivable entities (clients, vendors, assets, etc.) exist                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| —   | Security Shell (cross-cutting, §24)                                                                                                                    | ~~PARTIAL~~ → **COMPLETE**                               | **Corrected 2026-08-17.** The MFA/TOTP gap this cell was written to flag is closed. Migration `20260720043317_mfa_totp` adds `Founder.mfaSecretEncrypted` (AES-256-GCM via `apps/api/src/lib/mfa-encryption.ts` — encrypted, not hashed, because a TOTP secret must be recoverable to verify a code) and `Founder.mfaEnabled`, with enrolment/verify endpoints and a CLI recovery path (`npm run auth:reset-mfa`). `mfaVerified` is no longer hardcoded `false`. Live-verified 2026-07-20 (`218f106`). Argon2id, JWT, refresh-token rotation with replay defence and `requireFounder` remain as described. A full security audit ran 2026-08-11 (`c0d36ae`), fixing all CRITICAL/IMPORTANT findings                                                                                                                                                                               |
| —   | Backup Engine (cross-cutting, §29)                                                                                                                     | ~~DEFERRED~~ → **COMPLETE**                              | **Corrected 2026-08-17.** `npm run backup:create`, `backup:restore` and `backup:verify-drill` (`apps/api/src/cli/`). Live-verified 2026-08-11 (`94df1a5`). The drill is not merely available but _scheduled_: `.github/workflows/nightly-integrity.yml` runs `backup:verify-drill` alongside `verify:rollback`, `audit:db` and `verify:audit-trail` nightly, which is what makes this a backup **engine** rather than a backup script                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| —   | Two-Check Rule Enforcement (§7.6, cross-cutting)                                                                                                       | **COMPLETE**                                             | Enforced at the DB trigger level (Trigger 2), proven by live scenario tests                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| —   | Export Strategy / Accountant Pack (§25, XP-01)                                                                                                         | **PARTIAL** (unchanged)                                  | **Re-verified 2026-08-17 — genuinely unchanged.** CSV export still exists for Trial Balance and Founder Equity Statement (and printable views, e.g. `apps/web/src/components/clients/invoice-print-view.tsx`). A direct search for any accountant-pack implementation returns nothing. **XP-01's one-click branded multi-report bundle does not exist.** Listed explicitly because it is easy to lose in a list of things that did get built                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| —   | Dashboard Widgets (§28.1 — 10 named widgets)                                                                                                           | ~~2 of 10~~ → **5 of 10** — still **PARTIAL**            | **Corrected 2026-08-17, and this row corrects the audit finding too.** AUD-70 claims eight of ten now exist; that is wrong. **Built (5):** Money Snapshot, Company Timeline (as "Recent Activity"), **Renewals Due** (`renewals-due-widget.tsx`), **Client Due** and **Vendor Due** (both via the shared `components/due-tracking/due-widget.tsx`, rendered twice from `dashboard-page.tsx`). **Still missing (5):** Financial Health Score, Goals Progress, Budget Status, Reconciliation Status, AI Insights Feed — each still blocked on a module that is DEFERRED or PARTIAL above (Budget Status specifically needs budget-vs-actual, which `budget-service/` does not compute). Compliant extras beyond the named list, per DW-02: Founder Equity, Runway, and **This Month P&L** (added with the P&L report)                                                               |
| —   | Rollback Verification (Phase 1A technical debt)                                                                                                        | ~~DEFERRED~~ → **COMPLETE**                              | **Corrected 2026-08-17.** Apply → rollback → reapply was performed 2026-07-19 (`da00bd7`, V1 roadmap item 1): hand-written `rollback.sql` per migration plus `npm run verify:rollback` against a disposable scratch database, now also run nightly. `PROJECT-ROADMAP.md` recorded this on 2026-07-19; this file did not. The 2026-08-17 index migration shipped with proven rollback under the same discipline                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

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

**Added to V1 between 2026-07-19 and 2026-08-17** — all built and live-verified, none of which the
list above mentions because this file was not updated as they shipped:

- **Bank Reconciliation**: statement import, auto/manual matching, per-match investigate /
  resolve-duplicate / accept-correction, per-import reconciliation report, complete and reopen.
- **Client Due**: clients, invoices with numbered lines, receipts, aging and outstanding balances.
- **Vendor Due**: vendors, bills with numbered lines, payments, aging. Plus Office Expense.
- **Company Asset Register**: assets with classification, archive and disposal.
- **Subscriptions & Renewals**: recurring items and renewals, with a configurable reminder window.
- **Budgets**: budget register (create, read, update, archive). Not budget-vs-actual.
- **Documents Vault**: multipart upload, storage and linking.
- **Tags**: generic polymorphic entity tagging.
- **Audit Trail**: tamper-evident hash chain (Trigger 7 blocks UPDATE/DELETE), query API, Trace by
  entity, and independent chain verification run nightly.
- **MFA/TOTP**: encrypted secret, enrolment and verification, CLI recovery path.
- **Backup Engine**: create, restore and a verify-drill, all scheduled nightly.
- **Reports**: Profit & Loss, VAT Summary.
- **Dashboard**: Renewals Due, Client Due, Vendor Due, This Month P&L widgets.
- **Integrity work (2026-08-17)**: semantic account roles replacing hard-coded account codes;
  ERRCODE-based trigger error mapping; the `serializable-write` fix for Prisma silently swallowing
  deferred-trigger rejections; three journal indexes; INV-03 and INV-14 checks; fiscal-period lock
  enforcement (Trigger 10); CI database seeding and a nightly integrity workflow.

### What was intentionally deferred (in V1's locked Architecture scope, not yet built)

**Rewritten 2026-08-17.** The 2026-07-19 list below has been split in two, because most of it was
subsequently built. The original list is preserved underneath so the deferral history is not lost.

**Still not built, verified by direct search on 2026-08-17:**

- **Goals & goal attainment** — no `goals` or `goal_progress_snapshots` model, service, route or UI
- **Financial Health Score** — no `financial_health_snapshots`; no score computed anywhere
- **AI Insights Engine** — no `insights_log`; no insight generation anywhere
- **Projects, Engagements, Milestones & rate cards** — no such models. `Deal` is adjacent, not this
- **Budget vs. actual** — budgets are a register only; `budget-service/` computes no spend or
  variance, which is also why there is no Budget Status widget
- **Corporate tax provision & tax provision tracker** — account 2400 exists, nothing posts to it
- **Depreciation schedules** — the asset register exists and disposal works; scheduled
  depreciation does not
- **Branded accountant export pack (XP-01)** — CSV and print views only
- **Remaining reports:** P&L by service line/client, project budget-vs-actual, Asset Register
  report, budget vs. actual, goal attainment history, Financial Health trend
- **5 of the 10 named Dashboard widgets:** Financial Health Score, Goals Progress, Budget Status,
  Reconciliation Status, AI Insights Feed
- **Dual-approval infrastructure** for the six irreversible actions — no confirmations table, no
  service, no route. Two services (`money-account.service.ts`, `tag.service.ts`) explicitly note
  in comments that the BR-07/BR-08 gating decision belongs to an API/Confirmation layer that was
  never built
- ~~**Fiscal period locking**~~ — **closed 2026-08-17, while this correction was being written.**
  `FiscalPeriod` had carried an `OPEN|LOCKED` status since Phase 1A with nothing on the posting
  path consuming it. Migration `20260817060000_fiscal_period_lock_enforcement` adds **Trigger 10**
  (ERRCODE P0009, `FiscalPeriodLockedError`), which rejects an insert into a `CLOSED`/`LOCKED`
  period, and the verification engine's `no-postings-into-locked-periods` check (INV-14) now backs
  it up by detecting any write that got through anyway. Prevention _and_ detection, which is this
  project's standard pattern

**Built since 2026-07-19 — moved off the deferred list:** Bank Reconciliation Engine (2026-07-23),
Client Due and Vendor Due (2026-07-23), Company Asset Register (2026-07-27), Subscriptions &
Renewals register (2026-07-30), Budgets register (2026-08-10), VAT tracking + VAT Summary report
(2026-08-10), Documents Vault (2026-08-10), Tags (2026-07-19), Audit Trail hash-chain + query API +
Trace (2026-07-20), MFA/TOTP (2026-07-20), Backup Engine (2026-08-11), Profit & Loss report
(2026-07-29), Rollback Verification test (2026-07-19), and 3 dashboard widgets (Renewals Due,
Client Due, Vendor Due).

<details>
<summary>Superseded 2026-07-19 deferred list (kept per this project's record-the-supersession convention)</summary>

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

</details>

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

### Answer as of 2026-08-17

**Still no — but the gap is now small and specific, which was not true on 2026-07-19.** Of the
thirteen modules the 2026-07-19 answer named as missing, **nine now exist and are live-verified**
(Bank Reconciliation, Asset Register, Client Due, Vendor Due, Subscriptions & Renewals, Documents
Vault, Tax/VAT, Tags, MFA), and Budgets exists as a register. What remains unbuilt against the
locked V1 scope:

1. **Goals** and **goal attainment history**
2. **Financial Health Score**
3. **AI Insights Engine**
4. **Projects, Engagements & Milestones** (`Deal` is adjacent, not equivalent)
5. **Budget vs. actual** — and therefore the Budget Status widget
6. **Corporate tax provision** and the tax provision tracker
7. **Depreciation schedules**
8. **XP-01 branded accountant export pack**
9. **Dual-approval infrastructure** for the six irreversible actions
10. **5 of the 10 named dashboard widgets** — Financial Health Score, Goals Progress, Budget
    Status, Reconciliation Status, AI Insights Feed

Note the shape of that list: items 1-3 are a single coherent cluster (Architecture M10 plus Goals),
and items 5, 6, 7 and 10 largely fall out of it or out of budget-vs-actual. The remaining V1 scope
is closer to **two or three modules than to thirteen**.

**The founder decision framed in 2026-07-19 is still open and is now much easier to make.** Whether
to (a) build the remainder before calling V1 done, or (b) formally ratify a narrower V1 cut — the
way "V1 scope cut to Bangladesh-only, single-entity, single-currency" was ratified on 2026-07-15
(see `DECISIONS.md`) — remains a founder decision this file does not make unilaterally. It exists
so that decision is made against an accurate picture. **For four weeks it was not accurate**, which
is why roadmap item 0.10 treats that as a defect rather than a documentation chore: a governance
document that is binding when correct is actively harmful when stale, because it is still believed.

<details>
<summary>Superseded answer — 2026-07-19</summary>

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

</details>

---

## 6. Known Quality Caveats (added 2026-08-17)

Recorded here so the coverage picture above is not read as a quality claim it does not make.

- **The test suite must be run with `--no-file-parallelism` to pass.** Run in parallel, 8-13 tests
  fail at random. **Diagnosed, not fixed** (roadmap item 0.7): every test file shares one
  development database. The failures are an isolation artifact, not findings.
- **CI was not seeding its database until 2026-08-17**, which meant database-gated suites ran
  against empty tables and a stale assertion (36 vs 38 accounts) drifted undetected. `prisma db
seed` now runs in both `ci.yml` and `nightly-integrity.yml`.
- **A third owner is unblocked but unverified** — see M5's row in §3.
- **M6's `Deal` must not be counted as Projects & Engagements** — see M6's row in §3.

---

**Last Updated:** 2026-08-17
