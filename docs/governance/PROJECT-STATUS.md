# NIMIKH FOS — PROJECT STATUS

**This is the single source of truth for "where the project actually is right now."**

## MANDATORY UPDATE POLICY (binding, added 2026-07-16 per founder instruction)

This file is a **living document**. It must be updated automatically after every completed
milestone and must never be allowed to go stale. Concretely:

- **If any implementation work changes project state — a step completes, a blocker appears or
  clears, a test result changes, a phase advances — this file is updated as part of that work,
  not as a follow-up.** A commit that changes project state is not considered complete until this
  file reflects the new state.
- The **ten fields** below must always be present and current. A status update that's missing any
  of them is incomplete:
  1. **Current Git Commit**
  2. **Current Branch**
  3. **Current Phase**
  4. **Current Step**
  5. **Last Completed Task**
  6. **Next Planned Task**
  7. **Current Blockers**
  8. **Test Status**
  9. **Documentation Status**
  10. **Last Updated Timestamp**
- If this file and reality disagree, this file is wrong — fix it, don't work around it.

---

## Dashboard

```
==================================================
NIMIKH FOS — STATUS
==================================================
Current Git Commit      ebc284a (HEAD) — Tax/VAT (VAT Summary report)
                        feature+docs commit; this Documents Vault round's
                        own feature+docs commit follows
Current Branch          master
Current Phase           V1 Implementation Roadmap execution — roadmap
                        item 13 of 18 (Documents Vault, Architecture §23)
                        COMPLETE AND LIVE-VERIFIED as of 2026-08-10.
Current Step            Documents Vault (roadmap item 13) — a
                        research-only round first (14-point report: what
                        V1 requires, reusable capability, missing pieces,
                        which entities, storage strategy, metadata,
                        upload/view/download/archive/delete behavior,
                        access control, PDF/signature scope, file limits,
                        DB/API/frontend changes, ambiguities, deferrals).
                        Founder then locked the simplest of the options
                        presented (2026-08-10): local disk storage only,
                        no S3/AWS/Cloudinary; 10 MB max, a strict
                        extension+MIME allowlist (PDF, JPG/JPEG, PNG,
                        WEBP, DOC/DOCX, XLS/XLSX, CSV); drag-and-drop and
                        click-to-browse only, no email-in/mobile capture;
                        no unclassified-uploads inbox -- every upload
                        selects its linked record up front; checksum/
                        version fields stored but no version-history UI
                        (replace = archive-old-then-upload-new); UI on
                        Client/Deal/Invoice/Vendor/Bill/Office Expense/
                        Asset, Journal Entry backend-only; the existing
                        `requireFounder` gate only, no new permission
                        model; PDF generation/e-signature stay Export/
                        Accountant Pack's job, not this module's.

                        **Built:** `documents` table (one new table,
                        purely additive, mirroring `EntityTag`'s
                        polymorphic `linkedEntityType`/`linkedEntityId`
                        pattern exactly). `lib/document-storage.ts` --
                        strict extension+MIME allowlist (rejects `.exe`/
                        `.bat`/`.cmd`/`.sh`/`.js` and every unlisted type
                        by construction, plus a mismatched pair like a
                        renamed `.exe`), sha256 checksum, and a storage
                        key always server-generated
                        (`<documentId><extension>`) -- never the founder-
                        supplied filename, so there is no path-traversal
                        surface. `DocumentServiceImpl` injects only the
                        real disk-I/O functions (`DocumentFileStorage`);
                        checksum/validation stay plain pure-function
                        calls. Reuses the already-registered
                        `@fastify/multipart` plugin with a per-route 10 MB
                        limit override, not a global config change. Full
                        API: upload, list-by-entity, get, download
                        (streams the real bytes, storage path never
                        exposed), archive (DL-01/DM-05 -- never hard-
                        deleted). `document.uploaded`/`.archived` added to
                        the Event Catalog and Audit Trail chain
                        subscriber. Frontend: a generic `DocumentList`/
                        `UploadDocumentDialog` pair (mirrors
                        `EntityTagPicker`'s own "drop into any detail
                        page" precedent exactly), wired into six detail
                        pages plus a per-row dialog on Office Expenses
                        register (which has no detail page). 35 new
                        backend + 5 new frontend tests = 579 backend / 377
                        frontend passing, 0 regressions.

                        **Live-verified 2026-08-10** in a real
                        authenticated browser session (the same hand-
                        minted `RefreshToken`, never a password): created
                        a real Client, uploaded a real PDF (simulated file
                        selection via a `DataTransfer`/`File`
                        construction -- the same file-input state a
                        native drag-drop or click-to-browse populates),
                        confirmed it listed correctly (File/Type/Date/
                        Size/Uploaded By/Action, exactly the founder's own
                        table mockup), confirmed the physical file existed
                        on disk under a server-generated UUID name and its
                        stored checksum matched a fresh sha256 of the
                        actual bytes. Confirmed Download round-trips (200
                        OK, `Content-Disposition` attachment). Confirmed
                        uploading a `.exe` is rejected with a clear error
                        and never touches disk. Confirmed Archive requires
                        confirmation and never deletes the DB row or the
                        physical file (DM-05: 7-year retention). Confirmed
                        the Office Expense dialog-based integration
                        behaves identically to the full-page ones.
                        Verified dark mode and a 375px mobile viewport.
                        No bugs found. See DECISIONS.md for the locked-
                        decision writeups and CHANGELOG.md for the
                        complete outcome.

                        **Previous step, unchanged below, for context:**
                        Tax/VAT Tracking's VAT Summary report (roadmap
                        item 12), built and live-verified 2026-08-10 --
                        `ReportServiceImpl.getVatSummary`,
                        `/reports/vat-summary` page. 544 backend / 372
                        frontend passing at the time. Corporate Tax
                        Provision remains deferred, gated on founder/
                        accountant confirmation. See CHANGELOG.md for the
                        full outcome writeup.
Last Completed Task     Documents Vault, fully built and live-verified.
                        New: `lib/document-storage.ts`,
                        `repositories/document-repository/`,
                        `services/document-service/`, `routes/
                        documents.ts`, `api-contracts/document.ts`,
                        `dto/document.ts`; `components/documents/`
                        (`document-list.tsx`, `upload-document-
                        dialog.tsx`), `api/endpoints/documents.ts`,
                        `query/hooks/use-documents.ts`, `lib/format-
                        file-size.ts`. Extended: `events/catalog.ts`,
                        `events/audit-chain.subscriber.ts`, `app.ts`,
                        `config/env.ts`, seven entity pages (Client, Deal,
                        Invoice, Vendor, Bill, Office Expenses, Asset). 35
                        new backend + 5 new frontend tests, on top of the
                        544/372 baseline = 579 backend / 377 frontend
                        passing, 0 regressions. Typecheck/lint clean
                        across apps/api + apps/web + packages/shared.
Next Planned Task       Per the roadmap's own recommended sequence, item
                        14 (Backup Engine, Tier 2 item 14 -- flagged in
                        the roadmap's own text as a candidate to move
                        earlier: low complexity but protects irreplaceable
                        live data with zero automated backup coverage
                        today) is next in line -- no gating checkpoint.
                        Separately, Corporate Tax Provision (Tax/VAT
                        Tracking's deferred half) remains available
                        whenever the founder provides the required
                        computation-rule confirmation with their
                        accountant.
Current Blockers        None. Same unchanged, unrelated operational
                        prerequisite as always: founders must run
                        `auth:set-password` once each before first real
                        login -- this agent does not perform that step,
                        by policy.
Test Status             579 backend / 377 frontend passing, 0
                        regressions, all against the real live database
                        this round. `verify:rollback` PASS (13
                        migrations), `verify:audit-trail` PASS (1,293
                        rows, unbroken), `audit:db` PASS (9 passed, 1
                        pre-existing unrelated warning, 0 failed).
                        Typecheck clean across apps/api + apps/web +
                        packages/shared. Lint clean.
Documentation Status    Current. V1-IMPLEMENTATION-ROADMAP.md (item 13
                        marked ✅ DONE with the live-verification outcome
                        notes and the sequence-list entry updated),
                        DECISIONS.md (two new 2026-08-10 entries),
                        CHANGELOG.md (new entry), and PROJECT-STATUS.md
                        updated this round.
Last Updated Timestamp  2026-08-10
==================================================
```

**Progress is reported at the level it's actually meaningful at — a single aggregate percentage
across all 6 phases would imply false precision this early. See "Progress Detail" below.**

---

## Completed

- ✔ Architecture (v4.0, locked, self-certified against 4 checks)
- ✔ Independent Architecture Audit (7 Critical / 6 High / 10 Medium / 6 Low — all Critical/High
  folded into v4.0)
- ✔ Development Specification (v1.0, living)
- ✔ Technology stack decision (Node/TS/Fastify/Prisma/Postgres, React/Vite/Tailwind/shadcn,
  WebSocket)
- ✔ Branding (official logo wired app-wide, no placeholder ever)
- ✔ Design System (`docs/DESIGN-SYSTEM.md`) + first 14 reusable UI components
- ✔ Infrastructure scaffolding (monorepo, Docker Compose file, CI, git hooks, logging, error
  handling — all committed, none of it live-tested since Postgres has never actually run)
- ✔ 11-step feature implementation pipeline (mandatory, documented)
- ✔ Migration Review Rule, Rollback Test Requirement, Seed Verification Requirement, Per-Trigger
  Test Suite Rule (all documented, and the seed verification / test-suite structure actually
  built, not just described)
- ✔ Phase 1A Step 1 — Database Schema: 9 tables, 6 triggers (`schema.prisma`, `triggers.sql`),
  matches every rule traced from the Architecture (verified line-by-line 2026-07-16)
- ✔ Database ER Diagram (`docs/DATABASE-ER-DIAGRAM.md`)
- ✔ Financial Verification Framework — engine, 6 per-trigger test suites (47 tests), scenario
  library (10 worked-example scenarios), stress test, 2 CLI commands. **Built, internally
  verified, and committed** (`3775a2e`) — **not yet run against a live database.**
- ✔ Project governance system — `docs/governance/` (HANDOVER, PROJECT-STATUS, PROJECT-ROADMAP,
  CHANGELOG, KNOWN-ISSUES, DECISIONS), committed (`7381003`).
- ✔ Core Financial Engine (Phase 2 of the founder's implementation order) — all five services
  built with real logic, not stubs: **Journal Posting Service** (single gateway to
  journal_entries/journal_lines, input balance validation, serializable-transaction posting,
  atomic reversal composing both the original and its linked allocation reversal per BR-26),
  **Balance Engine** (single production source for every balance, always computed live),
  **Equity Engine** (Capital Contribution/Return, Profit Withdrawal, the 50/50 Profit/Loss
  Allocation sweep with AR-09 rounding — proven correct against the Architecture §7.1 worked
  example), **Transaction Engine** (Expense/Income/Transfer/Asset Conversion + delegates the
  three founder-equity actions to Equity Engine, per Architecture §28 UX-03's full action list),
  **Reference Number Service** (thin lookup only — assignment stays Trigger 6's job). Plus
  shared helpers (`LedgerErrors.ts` mapping all 7 trigger error codes, AR-09 rounding as a pure
  function, signed-amount-to-debit/credit-line helpers, money-account-type-to-GL-code lookup).
  **Fully typechecked, linted, and unit-tested (48 new DB-independent tests, all passing) —
  correctly NOT yet verified against a live database** (Docker still blocked); DB-gated
  integration test scaffolds exist for all five services and will run for real once Step 2-3
  unblock.
- ✔ Business Services layer (Phase 3 of the founder's implementation order) — 7 more services,
  all built on top of the Core Financial Engine, never a second balance/query implementation:
  **Founder Service**, **Money Account Service** (create/list/archive, DL-01 soft-delete only),
  **Chart of Accounts Service** (read-only), **Journal Query Service** (filtered, paginated),
  **Timeline Service** (TL-08 sweep suppression, correct Transfer headline-amount handling),
  **Financial Calculation Service** (Money Snapshot/BR-18, Runway/CF-02), **Report Service**
  (Trial Balance, Founder Equity Statement). 17 new DB-independent tests, all passing; DB-gated
  integration scaffolds for all 7 — **also correctly NOT yet verified live.**
- ✔ Service Layer hardening pass + 3 Business Layer payment wrappers + full API contracts layer
  (product-implementation-mode work, `c349988`/`cfadb25`) — self-reviewed, not a style refactor:
  extracted 2 real instances of duplicated logic (`resolveMoneyLocation` shared across Equity
  Engine + Transaction Engine, `sumDebitCredit` shared across Balance Engine's methods), found
  and fixed 2 real bugs (`recordExpense`/`recordIncome` silently discarded their `description`
  field instead of posting it as the entry's `reason`; an unknown `moneyAccountId` surfaced a raw
  Prisma error instead of a typed `NotFoundError`). Added **Subscription/Vendor/Client Payment**
  as thin Business Layer wrappers over `recordExpense`/`recordIncome` (two-layer module
  architecture, DECISIONS.md) — zero duplicated posting logic. Added `apps/api/src/api-contracts/`
  — DTOs + pure mappers for every domain type (journal entries, money accounts, founders, chart
  of accounts, timeline, reports, money snapshot), all monetary fields as fixed 2dp strings, so
  Phase 4 is mostly wiring these into Fastify routes. 63 new DB-independent tests, all passing.
- ✔ Second, systematic hardening pass (`215702e`) — grepped every `findUniqueOrThrow`/
  `findFirstOrThrow` across the Service Layer, classified caller-supplied vs. seed-fixed lookup
  keys, found and fixed 4 more instances of the NotFoundError-leak bug class (Transaction
  Engine's category/revenue account codes, Equity Engine's `founderId`, Report Service's
  `founderId`), extracted `resolveAccountByCode()` (removes duplicated "look up + verify type"
  logic between recordExpense/recordIncome), confirmed by exhaustive check that no further
  instances remained. Performance review: parallelized 3 sequential N+1 read loops via
  `Promise.all`; explicitly considered and **rejected** batching journal-line inserts via
  `createMany()` (order-ambiguity risk not worth the round-trip saved — documented in code).
  7 new tests.
- ✔ **Docker Desktop / WSL2 / PostgreSQL unblocked (2026-07-17)** — founder installed WSL2 and
  Docker Desktop; the Phase 1A Step 2-3 blocker that stood since 2026-07-16 is resolved.
- ✔ **Phase 1A Step 2 (Migration) — generated, reviewed, applied (`b462d5a`)** — 10-point automated
  Migration Review Package (schema-fidelity diff, trigger attachment, duplicate detection,
  destructive-SQL scan, live syntax dry-run inside a rolled-back transaction) passed before
  apply. 9 tables, 5 enums, 6 trigger functions, 7 trigger objects now live.
- ✔ **Phase 1A Step 3 (DB Tests, live) — the full verification sequence ran for real for the first
  time (`699f962`)**: Seed → verifySeed() → Trigger Tests → Invariant Tests → Scenario Tests →
  Stress Tests → `audit:db` → `verify:ledger`. All passed (205 tests, 0 failed). Surfaced and fixed
  2 real production bugs only a live database could catch: `getAccountBalance()`'s hard-coded
  credit-normal sign convention (wrong for ASSET/EXPENSE accounts, in both the production Balance
  Engine and the independent verification layer) and `JournalPostingService.reverse()`/`post()`
  re-mapping already-typed `AppError`s into a generic error. See CHANGELOG.md for full detail.
- ✔ **Phase 1A frozen as `v1.0.0-phase-1a` (`26f5687`)** — release snapshot
  (`docs/governance/PHASE-1A-RELEASE.md`) covering architecture/database/verification status, test
  summary, outstanding known issues, technical debt, risks, and the Phase 1B entry checklist.
- ✔ **Phase 1B — Repository Layer extracted (`350ba24`)** — pure architectural extraction, zero
  business-logic change: `Controllers -> Services -> Repository Interfaces -> Repository
Implementations -> Prisma -> PostgreSQL`. 9 repository interfaces (Founder, Account,
  MoneyAccount, Journal, JournalLine, FiscalPeriod, Policy, ReferenceNumber, Report), one Prisma
  implementation each; all 12 services rewired via constructor injection — no Service depends on
  `PrismaClient` directly anymore. `JournalPostingService`'s own transaction composition (BR-26)
  now runs through a `JournalUnitOfWork` abstraction, same `SERIALIZABLE` guarantee, proven by a
  real-transaction rollback test. Self-review caught and fixed one real layering violation (a
  repository importing a Service Layer type — moved the type's canonical home into the
  repository). 10 new tests; 215/215 total, 0 regressions.
- ✔ **Phase 1C — API platform, incl. Founder Login (`975959d`, migration `a9be1a2`)** — shared
  infra (correlation ids, metrics, audit log, OpenAPI-from-zod), Argon2id auth with refresh-token
  rotation and replay defense, `requireFounder` authorization, 8 controller domains / 25+
  endpoints. 245/245 total, 0 regressions.
- ✔ **Phase 1D — Event Platform, incl. WebSocket transport (`e7e2300`)** — transport-agnostic
  `InMemoryEventBus`, typed 10-event catalog, post-commit-only publishing, WebSocket rewired as
  one subscriber among future ones. 263/263 total, 0 regressions.
- ✔ **Phase 1E — Frontend Foundation (`bd5d148`, `aef6e3b`)** — the platform every future React
  page stands on: API SDK, Auth Context (in-memory access token, sessionStorage refresh token,
  single-flight refresh dedup), TanStack Query (shared key factory, one worked optimistic-update
  example), Realtime (WebSocket as pure cache-invalidation signal, payload never trusted), global
  UI infrastructure (Toast, Theme, Notification, Confirm providers, QueryBoundary), and routing
  (login, protected stub pages per domain, 404, unauthorized) — deliberately no real business
  screens yet, per explicit founder scope. 305/305 total (263 backend + 42 frontend), 0
  regressions to either suite.
- ✔ **Phase 2 Module 1 — Dashboard (`5769cf3`)** — the first real business screen: Money Snapshot,
  Founder Equity, Runway, Recent Activity widgets, all backend-computed, zero financial math in
  React. Found and fixed a real responsive bug in the shared AppShell nav (mobile horizontal
  overflow, pre-existing Phase 1E chrome never before exercised at mobile width). 27 new tests,
  332/332 total (263 backend + 69 frontend), 0 regressions.
- ✔ **Phase 2 Module 2 — Journal Workspace (`d371e90`)** — the system's primary accounting
  workflow: journal list (filters, reference-number search, cursor pagination), journal detail
  (resolved ledger lines, reversal linkage, status badge), and a New Entry flow covering all 10
  backend posting workflows plus Reverse with a BR-02/BR-26-aware confirm dialog. Every backend
  rejection renders verbatim; zero business logic duplicated in React. Two new Design System
  primitives (Select, Textarea — native elements). 100 new tests, 385/385 total (263 backend + 122
  frontend), 0 regressions.
- ✔ **Phase 2 Module 3 — Money Accounts (backend `f41f4cd`, frontend `366857d`)** — list/create/
  rename/archive plus a detail page with a Timeline-backed activity panel and bidirectional
  reference links (Dashboard <-> Money Account detail <-> Journal, pre-filtered). One founder-
  approved, metadata-only backend addition (PATCH /money-accounts/:id — id/type/balance/history
  never change). Found and fixed a real latent bug in Phase 1E's one optimistic-update example
  (`useArchiveMoneyAccount` confused list- and detail-shaped cache entries sharing a key prefix),
  proven via a regression test that fails against the old code. 65 new tests (61 frontend + 4
  backend), 424/424 total (267 backend + 157 frontend), 0 regressions.
- ✔ **Phase 2 Module 4 — Chart of Accounts (`74fed76`, frontend only)** — a read-only master-data
  screen: list (search, type/status filters), detail page (code/name/type/equity-subtype/founder/
  status plus the backend's own Trial Balance debit/credit figures for that account), "View in
  Journal" deep link. Confirmed the backend has no hierarchy anywhere in the schema, so this
  deliberately stayed a flat table rather than inventing a tree. No backend contract changes.
  Extended the Journal Workspace with a new Account filter (deep-link support). 24 new tests,
  448/448 total (267 backend + 181 frontend), 0 regressions.
- ✔ **Phase 2 Module 5 — Timeline (`b92abe0`, frontend only)** — the audit trail over the ledger: a
  filterable, paginated feed (event type, founder, Money Location, date range, reference-number
  search) plus a plain-language Event Detail dialog per entry, with a "View full Journal entry"
  link and, for reversals, a "View original entry" link (both real ids from the already-fetched
  payload, no extra request). Deep-linkable via URL (founderId/moneyAccountId/entryType/dateFrom/
  dateTo), mirroring the Journal Workspace's existing pattern. No backend changes — GET /timeline
  and its realtime invalidation already covered every filter needed. 28 new tests, 476/476 total
  (267 backend + 209 frontend), 0 regressions. Live-verified end to end including a genuine
  cross-tab realtime check (posted in one tab, watched an already-open Timeline in another pick it
  up via WebSocket invalidation with zero manual reload).
- ✔ **Phase 2 Module 6 — Financial Reports (`bd88884`, frontend only)** — Trial Balance (every
  account's live debit/credit balance, backend-verbatim totals and Balanced verdict, search/type
  filtering that never touches the totals row) and Founder Equity Statement (Capital + Profit Share
  entry tables with running balances, closing-balance StatCards, one page per founder, no entry-
  level filtering by design — a running-balance ledger is sequential). Export (a new presentation-
  only CSV utility) and Print (`window.print()` + Tailwind's `print:` variant) satisfy the founder's
  explicit "render, filter, export, print — never derive" scope; the Phase-5-scoped branded PDF pack
  stays out of scope. No backend changes. Found and fixed a real bug during live verification: the
  Trial Balance page conflated "backend genuinely has zero lines" with "filters hid everything,"
  showing a misleading empty-state message — now two distinct states. 21 new tests, 497/497 total
  (267 backend + 230 frontend), 0 regressions.
- ✔ **Phase 2 Module 7 — Founder Settings (`b705bc3`, frontend only)** — the final Phase 2 module.
  Researched the Founder Service/Repository/routes/DTOs/Auth Service before writing code, per
  explicit founder instruction not to assume update functionality exists. Confirmed no founder
  update/edit endpoint, no password-change API endpoint (CLI-only by a locked, documented decision),
  no company-information endpoint, no session-list endpoint, no audit-log query endpoint, and
  `founder.updated` is a dormant event type never published — none of it blocked the module since
  nothing planned required an unsupported feature. Replaced the `/founders` placeholder with
  `/settings`: a personal profile/account page for the currently signed-in founder (`useAuth()`),
  not a directory of both founders (Dashboard's Founder Equity widget already covers that
  comparison). Three sections: Profile (name), Equity Summary (same labels/source as the Dashboard
  widget), Account & Security (an honest CLI-only password note, plus Sign Out). Deleted
  placeholder-page.tsx and the old founders-page.tsx — the last Phase 1E platform stub in the app.
  7 new tests, 504/504 total (267 backend + 237 frontend), 0 regressions.

**Phase 2 Module 1-7 (the business-screen buildout) is complete — all 7 modules built, tested, and
live-verified.** See [`VERSION-1-FEATURE-COVERAGE.md`](VERSION-1-FEATURE-COVERAGE.md) for what this
does and does not complete against the Dev Spec's actual Phase 2 (Money In/Out ✔ + Timeline ✔ done;
Asset Register + Client/Vendor Due still unbuilt) and against the locked Architecture's full V1
scope.

- ✔ **Documentation reconciliation (2026-07-19, docs-only, no source changes)** — founder-directed,
  pre-RC1: compared PROJECT-ROADMAP.md/PROJECT-STATUS.md/CHANGELOG.md/DECISIONS.md against the
  locked Architecture and current implementation. Found and fixed 3 stale/inconsistent items in
  PROJECT-ROADMAP.md (Phase 1's 1C/1D/1E bars, Phase 2's bar, the Milestones table) and 1 in
  HANDOVER.md (predated all of Phase 2 Module 1-7). Produced
  [`VERSION-1-FEATURE-COVERAGE.md`](VERSION-1-FEATURE-COVERAGE.md) (new): a Feature Coverage Matrix
  classifying every Architecture M1-M14 module and cross-cutting concern as COMPLETE/PARTIAL/
  DEFERRED/OUT OF SCOPE against actual code (verified via direct schema/service/route inspection,
  not memory), plus a Version 1 Feature Checklist. Surfaced one previously undocumented gap: MFA
  (Architecture §24 SEC-02) was never implemented. Verdict: **not yet Feature Complete against the
  Architecture's full locked V1 scope** — what's shipped is a complete, correct Core Ledger +
  Reporting product, a real subset of V1, not all of it.

- ✔ **V1 Implementation Roadmap produced (2026-07-19, docs-only)** — founder-directed, no code:
  every DEFERRED/PARTIAL item from `VERSION-1-FEATURE-COVERAGE.md` turned into an 18-item,
  dependency-ordered plan in [`V1-IMPLEMENTATION-ROADMAP.md`](V1-IMPLEMENTATION-ROADMAP.md) (Tier 1
  Critical / Tier 2 Important / Tier 3 Nice to Have), each with backend/frontend scope, complexity,
  dependencies, risks, and a recommended sequence. Approved by the founder: "Follow the roadmap
  exactly."

- ✔ **Rollback Verification Test (2026-07-19, roadmap item 1 of 18, Tier 1-adjacent)** — closed the
  Phase 1A technical debt item open since 2026-07-17. Hand-written `rollback.sql` added alongside
  both applied migrations; new CLI drill `npm run verify:rollback`
  (`apps/api/src/cli/verify-rollback.ts`) proves apply → rollback → reapply against a disposable
  scratch database (never the real one) — schema/trigger/function snapshot plus a functional smoke
  check (balanced entry posts with a correct reference number, unbalanced entry rejected BR-01,
  UPDATE on `journal_lines` rejected BR-02), identical before rollback and after reapply. Passed
  twice (repeatability). Real database confirmed untouched via `audit:db` before and after. Found
  one genuine Prisma CLI limitation along the way (`migrate resolve --rolled-back` only recovers a
  _failed_ migration, not an intentional rollback of a healthy one) and worked around it with a
  documented, verified alternative — see DECISIONS.md. No financial logic, business rule, API, or
  frontend code touched. 504/504 existing tests still passing, 0 regressions.

- ✔ **Tags (2026-07-19, roadmap item 2 of 18, Tier 1)** — a generic, entity-agnostic tagging system
  (Architecture §20), built explicitly as shared infrastructure for future modules (Company Asset
  Register, Documents Vault, Client/Vendor Due) rather than wired into any existing entity. Backend:
  `Tag`/`EntityTag` models (entityType a free-form string, never an enum), one migration + hand-
  written rollback.sql (verify:rollback drill extended to cover it), TagRepository/
  EntityTagRepository, TagService (vocabulary CRUD + generic attach/detach/listAttachmentsForEntity),
  6 routes, 5 events, TAG-02's 8-tag starter set seeded. Frontend: SDK, query hooks, a `/tags`
  management page, and a reusable `EntityTagPicker` component — deliberately not consumed by any
  page yet, since no real taggable entity exists. Two scope decisions recorded (no color field; no
  premature UI integration) and one mid-build redesign (EntityTagDto nests the tag, not just its id)
  — see DECISIONS.md. 20 new backend tests, 18 new frontend tests, 0 regressions (286 backend / 253
  frontend). Live-verified: create, rename, archive, and duplicate-name rejection all confirmed
  against the real backend. Docker Desktop went unresponsive for ~40 minutes mid-round (same
  "Inference manager"-class symptom as the earlier documented incident) — flagged, not
  force-recovered, DB-independent work continued meanwhile, real database confirmed untouched
  throughout.

- ✔ **Bank Reconciliation Engine (2026-07-21 build, 2026-07-23 live-verified — roadmap item 5 of
  18, Tier 1)** — the founder's own "highest-risk accounting module in the entire system."
  Researched first per instruction, found and reported a real planning gap (BR-04/BR-07/BR-16) and
  four real matching-rule ambiguities rather than guessing either; founder resolved all of it
  explicitly — see DECISIONS.md. Built `StatementImport`/`StatementLine`/`ReconciliationMatch`/
  `ReconciliationReport` (purely additive), a CSV parser, a pure matching engine implementing every
  §12.2 row plus the four founder resolutions, and a `ReconciliationService` that never writes to
  the ledger directly — every correction/classification/reversal calls the existing, unchanged
  Journal Posting Service/Transaction Engine. Full API, DTOs, SDK, and a three-page frontend
  (import, matching workspace, report). Founder accepted the implementation on 2026-07-21 but
  explicitly withheld production approval pending an 8-step live-verification sequence once
  Docker/Postgres returned. **Completed 2026-07-23:** migration applied; `verify:rollback` PASS (6
  migrations); `verify:audit-trail` PASS (112 rows, unbroken); `audit:db` PASS (9 passed, 1
  pre-existing unrelated warning, 0 failed); full backend suite 377/0 failed; full frontend suite
  280/0 failed; the required live flow (import → auto-match → manual resolution → correction
  posting → complete → report → Audit Trail cross-check → rollback verification → database
  integrity) driven end-to-end over direct HTTP against the real running server with a hand-minted
  access token, the same login substitution already established for the MFA/Audit Trail rounds;
  development database confirmed pristine afterward. This run found and fixed one genuine service
  bug — `acceptCorrection`'s reversal and replacement journal lines weren't linked to any
  `ReconciliationMatch`, so the "still outstanding" query double-counted them and produced a
  spurious balance-mismatch rejection (caught by the hard stop doing its job, not a silent wrong
  number) — and rescoped one pre-existing test (`financial-calculation.service.test.ts`'s CF-02
  case) off an "empty dev database" assumption the live run permanently invalidated, after
  confirming that assumption was isolated to that one test, not a broader pattern. See
  V1-IMPLEMENTATION-ROADMAP.md item 4 for the full outcome writeup.

- ✔ **Client Due (2026-07-23, built and live-verified same session — roadmap item 6 of 18, Tier 1)**. Researched first per instruction: found the Development Specification's own §14.1 schema
  sketch (Engagements/Projects/Milestones/Rate Card Versions, RV-06/RV-07/RV-04) substantially
  larger than the roadmap item's own summary, and a genuine ambiguity over whether invoices post to
  the ledger at invoice time or receipt time. Reported both; founder resolved everything explicitly
  — see DECISIONS.md (6 new entries). Built `Client`/`Invoice`/`InvoiceLine`/`Receipt` (purely
  additive), Trigger 8 (BR-05 invoice numbering, its own independent counter, mirroring Trigger 6's
  exact shape), and a `ClientDueService` whose `recordReceipt` is genuinely atomic with its journal
  entry — a new, narrowly-scoped `ReceiptUnitOfWork` wraps one transaction around
  `JournalPostingService.postWithinTransaction` (newly public) and `ReceiptRepository.create`,
  directly closing the class of gap the Bank Reconciliation round's set-after-the-fact
  `resultingJournalEntryId` pattern could leave open. Client Due/aging/overdue computed live in
  TypeScript, never a stored column. Full API/DTOs/SDK and a three-page frontend (Clients, Client
  detail, Invoice detail) plus a Dashboard widget. Live-verified in a real authenticated browser
  session (a genuinely-minted `RefreshToken`, not a password — this agent never sets one): created a
  client, a VAT invoice, recorded a partial receipt, confirmed the posted journal entry's
  proportional Money/Revenue/VAT split, watched status transition Unpaid → Partially Paid live, and
  confirmed the Dashboard widget matched. 34 new backend tests + 13 new frontend tests, 416 backend
  / 293 frontend passing, 0 regressions. `verify:rollback` (7 migrations), `verify:audit-trail` (370
  rows, unbroken), `audit:db` (9 passed, 1 pre-existing unrelated warning, 0 failed) all clean; test
  fixtures reversed/archived afterward. See V1-IMPLEMENTATION-ROADMAP.md item 5 for the full outcome
  writeup.

- ✔ **Vendor Due (2026-07-23, built and live-verified same session — roadmap item 7 of 18, Tier 1)**. Researched first per instruction, explicitly reviewing the existing Client Due
  implementation before writing any code: found Architecture §14.2 has no BR-10-equivalent fixed
  payment term for bills, no DU-03-equivalent overdue rule, and no VAT rule of any kind for vendor
  bills; the Development Specification's `bills` schema sketch has no `due_date` field at all.
  Reported all of it; founder resolved every open question explicitly — see DECISIONS.md (6 new
  entries). The shared due/aging/status-badge/dashboard-widget infrastructure was extracted from
  Client Due and regression-tested BEFORE any Vendor Due code was written (`services/due-tracking/`,
  `dto/due-tracking.ts`, generic `DueStatusBadge`/`DueWidget`) — repositories, CRUD services, and
  unit-of-work classes stayed deliberately separate, per the founder's own explicit instruction.
  Built `Vendor`/`Bill`/`BillLine`/`Payment`/`BillNumberCounter` (purely additive), Trigger 9 (BILL
  numbering, its own independent counter, mirroring Trigger 8's exact shape), and a
  `VendorDueService` whose `recordPayment` is genuinely atomic with its journal entry — a new,
  narrowly-scoped `PaymentUnitOfWork` (deliberately separate from `ReceiptUnitOfWork`) wraps one
  transaction around `JournalPostingService.postWithinTransaction` (already public from the Client
  Due round) and `PaymentRepository.create`. A Payment posts exactly 2 ledger lines (no VAT line,
  unlike a Receipt's up-to-3) and, unlike a Receipt, is a genuine outflow that can be rejected by
  the Two-Check Rule (BR-19) — proven by its own dedicated live-database test. Full API/DTOs/SDK and
  a three-page frontend (Vendors, Vendor detail, Bill detail) plus a Dashboard widget built on the
  now-generic `DueWidget`, rendered alongside Client Due's. Live-verified in a real authenticated
  browser session (the same hand-minted `RefreshToken`, never a password): created a vendor, a bill
  (confirmed dual numbering and no VAT split), recorded a partial payment, confirmed the posted
  journal entry's exact 2-line EXPENSE shape, watched status transition Unpaid → Partially Paid
  live, and confirmed the Dashboard showed both Due widgets side by side. 36 new backend tests + new
  frontend tests, 452 backend / 314 frontend passing, 0 regressions. `verify:rollback` (8
  migrations), `verify:audit-trail` (453 rows, unbroken), `audit:db` (9 passed, 1 pre-existing
  unrelated warning, 0 failed) all clean; test fixtures reversed/archived afterward. See
  V1-IMPLEMENTATION-ROADMAP.md item 6 for the full outcome writeup.

- ✔ **Company Asset Register (2026-07-27, built and live-verified same session — roadmap item 8 of
  18, Tier 1)**. Researched first per instruction, reviewing the Architecture, Development
  Specification, existing Asset-related accounts, Journal/Transaction Engine, Audit Trail, Event
  Platform, Tags infrastructure, Timeline, Dashboard, Report Service, and Documents Vault roadmap
  before writing any code: found Architecture §13 has only five rules; `recordAssetConversion`
  already existed live since Phase 1A with its own code comment anticipating exactly this Phase 2
  wrapping; no scheduler/cron infrastructure exists anywhere for AS-04's "auto-post," and the
  Development Specification places depreciation in Phase 4; `EntityTagPicker` had never been
  consumed by a real page. Reported all of it; founder resolved seven open questions explicitly —
  see DECISIONS.md (6 new entries): V1 scope is Register/Acquisition/Disposal/Status/
  Classification/Tags/Search only, depreciation entirely deferred; Asset Register becomes the sole
  canonical posting path — the standalone Asset Conversion workflow is fully removed, not hidden;
  disposal is a tracked, once-only event; Gain and Loss on Disposal get separate accounts; category
  is metadata only. Built `Asset` (purely additive except one enum extension — the first migration
  in this project to extend a live enum, `ASSET_DISPOSAL` added to `JournalEntryType`, whose
  rollback does the standard Postgres rename-recreate-swap dance), two new accounts (`6800 Loss on
Asset Disposal` EXPENSE, `7100 Gain on Asset Disposal` OTHER — typed opposite to satisfy
  `BalanceEngine.isDebitNormal`), and an `AssetRegisterService` whose `acquireAsset`/`disposeAsset`
  are both genuinely atomic with their journal entries via a shared `AssetUnitOfWork`. A disposal
  posts `gainLoss = proceeds − cost` as a 2- or 3-line entry, never writing a zero-amount line. The
  old standalone Asset Conversion workflow was deleted outright across ~12 files. Full API/DTOs/SDK
  and a two-page frontend (Assets list, Asset detail with `EntityTagPicker`'s first real
  consumption) — no new Dashboard widget needed, since the Money Snapshot's existing "Company
  Assets" figure already reflected every acquisition/disposal live. Live-verified in a real
  authenticated browser session (the same hand-minted `RefreshToken`, never a password): acquired
  an asset, confirmed the 2-line `ASSET_CONVERSION` posting, disposed it at a gain, confirmed the
  3-line `ASSET_DISPOSAL` posting and the Dashboard's exact ৳500.00 net-worth increase, confirmed
  double-dispose rejection at both the UI and service level, and confirmed the tag filter genuinely
  filters (not a no-op). No service bugs found this round. 20 new backend tests + new frontend
  tests, 469 backend / 322 frontend passing, 0 regressions. Found and fixed two pre-existing test
  fragilities: `api-integration.test.ts`'s hardcoded account count, and five absolute-founder-
  capital-balance assertions across `equity-engine`/`balance-engine`/`transaction-engine`/
  `trigger-3`/the scenario library that broke once this round's own live verification funded a test
  Money Account — fixed by reversing that funding Capital Contribution (restoring the shared dev
  database's baseline exactly) rather than patching five more files, plus rewriting
  `asset-register.atomicity.test.ts`'s own equivalent absolute assertion to a before/after delta.
  `verify:rollback` (9 migrations), `verify:audit-trail` (622 rows, unbroken), `audit:db` (9
  passed, 1 pre-existing unrelated warning, 0 failed) all clean; test fixtures reversed/archived
  afterward. See V1-IMPLEMENTATION-ROADMAP.md item 7 for the full outcome writeup.

- ✔ **Profit & Loss Report (2026-07-30, built and live-verified same session — roadmap item 9 of
  18, Tier 2)**. Researched first per instruction, reviewing Architecture §26, the existing Trial
  Balance implementation, Financial Calculation Service, Balance Engine, Journal Engine, Timeline,
  Dashboard, Report Service, and the existing CSV/Print infrastructure before writing any code:
  found Architecture §26 itself has no worked example or rule numbers, unlike most other sections;
  every existing balance method computes since-inception or as-of-a-point, never a bounded period
  movement; and, the highest-leverage finding, the Profit/Loss Allocation sweep (§7.3), described
  as "real-time, continuous," has no caller anywhere in the live system —
  `EquityEngine.allocateProfitOrLoss` is fully built and unit-tested but is dead code. Reported all
  of it; founder resolved six open questions explicitly — see DECISIONS.md (4 new entries): the
  report is computed directly from Revenue/Expense/Other movements, never from Profit Share
  balances, `3900 P&L Summary (Clearing)`, or the sweep; structure is Revenue / Expenses /
  Operating Profit / Other Income / Other Expense / Net Profit, `3900` unconditionally excluded;
  "P&L by Client" deferred, V1 covers overall P&L plus GL-account classification only; default
  period is the current calendar month; Trend/YoY deferred, no charting library introduced; a
  Dashboard widget reuses the exact same calculation as the report. Built
  `BalanceEngine.getAccountMovementForPeriod` (new — the same sign convention as
  `getAccountBalance`, scoped by an `entryDate` range, built on the existing
  `aggregateDebitCredit` primitive) and `ReportServiceImpl.getProfitAndLoss` (per-account
  classification mirroring `getTrialBalance`'s own pattern, OTHER accounts bucketed into Other
  Income/Other Expense by their own per-period sign — the same "abnormal but valid position"
  convention `getTrialBalance` already uses, so a future OTHER account classifies correctly with
  zero code changes). No new migration — a pure read-side addition. Full API/DTOs/SDK and a report
  page (required date-range picker defaulting to the current calendar month, CSV export and Print
  reusing existing infrastructure verbatim) plus a Dashboard "This Month" widget calling the
  identical endpoint/hook — no second calculation, no new backend route for the widget.
  Live-verified in a real authenticated browser session (the same hand-minted `RefreshToken`,
  never a password): posted a real Income and Expense, confirmed the report showed the exact
  expected Revenue/Expenses/Operating Profit/Net Profit figures, confirmed the Dashboard widget
  showed identical figures, confirmed a custom date range with no activity correctly refetched to
  all-empty, and confirmed Export CSV and Print both worked. No service bugs found this round. 20
  new backend tests + 12 new frontend tests, 474 backend / 331 frontend passing, 0 regressions.
  `verify:rollback` (9 migrations), `verify:audit-trail` (666 rows, unbroken), `audit:db` (9
  passed, 1 pre-existing unrelated warning, 0 failed) all clean; test fixtures reversed/archived
  afterward. See V1-IMPLEMENTATION-ROADMAP.md item 8 for the full outcome writeup.

- ✔ **Subscriptions & Renewals Register (2026-07-31, built and live-verified same session —
  roadmap item 10 of 18, Tier 2)**. Researched first per instruction, reviewing Architecture §15,
  the Development Specification, Client Due, Vendor Due, Asset Register, Journal Engine, Balance
  Engine, Event Platform, Audit Trail, Dashboard, Timeline, Report Service, and the Policies table
  before writing any code: found no scheduler/cron infrastructure exists anywhere in this codebase
  (only a code comment naming "email, push, webhooks" as hypothetical future subscribers);
  `recordSubscriptionPayment` already existed live, structurally identical to how
  `recordAssetConversion` predated Asset Register; `Policy` had never been read by any Service
  Layer consumer. Reported all of it; founder resolved seven open questions explicitly — see
  DECISIONS.md (6 new entries): Vendor is optional; the reminder is V1 in-app only (Dashboard
  widget + Subscription Register highlighting, no Email/Push/SMS); the reminder window is a new
  Policy, `subscription_reminder_window_days` (default 14); the Subscription Register becomes the
  sole canonical renewal workflow — the old free-text flow is fully removed, mirroring Asset
  Register's own precedent (not Vendor/Client Payment's, which stayed); cycles are a fixed
  Monthly/Quarterly/Yearly enum; no status enum, "Lapsed" is computed live from `nextRenewalDate`;
  every renewal creates a history record linked to its journal entry. Built `RecurringCycle` +
  `RecurringItem` + `RecurringItemRenewal` (purely additive), the reminder-window Policy as
  `PolicyRepository`'s first real Service Layer consumer, and a `SubscriptionServiceImpl` whose
  `markRenewed` is genuinely atomic with its journal entry via a new `SubscriptionUnitOfWork`
  (journal post, renewal-history row, `nextRenewalDate` advancement, in that write order so a
  failed write can never leave a partial result). `addCycle` is a pure, unit-tested date-math
  function that clamps to the target month's own last day and always advances from the
  subscription's own prior `nextRenewalDate`, never from "today." The old free-text Subscription
  Payment workflow was removed outright across 12 files. **Found and fixed a genuine bug this
  round:** BR-19 rejections on `markRenewed` were reaching the HTTP layer as a generic 500 instead
  of 422, because `JournalPostingService.postWithinTransaction()` deliberately never maps raw
  database errors itself — fixed in `markRenewed`; the identical, still-unfixed gap was found in
  `VendorDueServiceImpl.recordPayment` (masked by a test that only checked the raw error message,
  never the HTTP status) and flagged as a separate follow-up rather than expanding this round's
  scope. Full API/DTOs/SDK and a two-page frontend (Subscriptions list with live "Due Soon"/
  "Lapsed" badges, Subscription detail with Mark as Renewed/Archive/renewal history) plus a
  Dashboard "Renewals Due" widget mirroring Recent Activity's own preview-plus-view-all shape — all
  three surfaces derive "due soon"/"lapsed" from one shared pure function. Live-verified in a real
  authenticated browser session (the same hand-minted `RefreshToken`, never a password): confirmed
  the old Subscription Payment entry type is genuinely gone from the New Entry picker; registered a
  subscription and confirmed it showed "Due Soon" immediately; funded a fresh Money Account via a
  real Capital Investment; Marked it as Renewed, confirming the posted journal entry's exact 2-line
  `EXPENSE` shape, the renewal history row, and `nextRenewalDate` advancing exactly one month;
  confirmed the Dashboard's Money Snapshot/This-Month P&L/Renewals Due widgets all updated
  consistently and the renewed subscription correctly dropped out of "due soon"; confirmed Archive
  preserved renewal history. 27 new backend tests + 24 new frontend tests, net of removing the old
  workflow's own tests, 497 backend / 354 frontend passing, 0 regressions. `verify:rollback` (10
  migrations), `verify:ledger`, `verify:audit-trail` (779 rows, unbroken) all clean; test fixtures
  left in the shared dev database in their natural end state (archived). See
  V1-IMPLEMENTATION-ROADMAP.md item 9 for the full outcome writeup.

- ✔ **Client Management & Business Operations (2026-08-09, built and live-verified same round as
  the decision-lock, roadmap item 12 of 18, built out of the roadmap's own recommended sequence
  order by explicit founder go-ahead)**. Founder's 2026-07-31 decision block expanded Client
  Management into a "CRM + Project Management + Accounting" hybrid across 9 areas; a reconciliation
  report was produced first, mapping existing capability (installment support ~80% already built
  via `Receipt[]`/`computeInvoiceDue()`) against genuinely new asks (no Deal/Contract concept
  anywhere; no PDF or `.xlsx` library in the stack; branding wired in only at the favicon; no
  search capability for any entity; the requested client-scoped activity history conflicts with
  Architecture TL-01's "Timeline is never a second data store" lock). The founder resolved every
  open question explicitly (2026-08-09) — see DECISIONS.md: `One Client -> Many Deals -> Many
Invoices`; `Receipt` extended with only `method`+`note`; `Client` extended with companyName/
  phone/email/address/logo/notes; Client History built as a fully live-derived view (no new
  event-log table) — TL-01 and the global Timeline untouched; Client search added, not a universal
  search engine; a new `OfficeExpense` model posting through the existing Transaction Engine to one
  fixed GL account (`6900 Office Expenses`); Documents/attachments, real PDF generation, and real
  `.xlsx` generation all explicitly deferred to their own already-separate roadmap items; one
  reusable `<BrandLogo>` component. Built `Deal` (no reference-number counter — never requested)
  and `OfficeExpense` (atomic via a new `OfficeExpenseUnitOfWork`, self-mapping
  `postWithinTransaction` errors, learned from the Subscriptions round's identical gap) — one
  purely-additive migration, plus additive columns on Client/Invoice/InvoiceLine/Receipt.
  `ClientDueServiceImpl.createInvoice` now requires and validates a `dealId`; added
  `searchClients`/`getClientActivity`. Frontend: `<BrandLogo>` (Login/App Shell/Invoice print),
  expanded Client profile + search, a new Deal workspace, `CreateInvoiceDialog` now requires a
  `dealId` (invoices are created from a Deal's own page, never directly from Client) plus optional
  Qty/Unit Price auto-filling Amount, `RecordReceiptDialog` gained Method/Note,
  `InvoiceDetailPage` gained Print + a dedicated `InvoicePrintView` (`window.print()` only, no PDF
  library), a new Office Expense Register page. Live-verified in a real authenticated browser
  session (the same hand-minted `RefreshToken`, never a password): full Client → Deal → Invoice →
  partial Receipts → PAID → Deal Completed flow, Tags on a Client for the first time, Client search
  by email substring, Print's DOM content and the logo asset confirmed, an Office Expense's journal
  entry confirmed as exactly `Dr 6900 / Cr Money GL`, Dashboard/P&L reflected correctly, Login page
  logo confirmed. **Two real bugs found and fixed** (only reachable via a real multi-step session):
  Client Activity sorted same-day payments before the Deal/Invoice that created them (fixed by
  sorting/stamping payment activity on `Receipt.createdAt` instead of the date-only
  `receivedDate`); Client Activity summaries double-prefixed their own label (fixed by rendering
  the backend's already-complete `summary` verbatim). **Also found and fixed, unrelated to this
  feature:** a stray, never-reversed Capital Contribution + Expense pair left over from the
  Subscriptions round (2026-07-31) was inflating the shared dev database's founder-capital baseline
  by ৳1,000, breaking 9 pre-existing tests across 7 unrelated files — reversed via the real
  `JournalPostingService`, restoring the documented pristine baseline. 27 new backend tests + 20
  new frontend tests, 524 backend / 361 frontend passing, 0 regressions. `verify:rollback` (11
  migrations), `verify:audit-trail` (1,067 rows, unbroken), `audit:db` (9 passed, 1 pre-existing
  unrelated warning, 0 failed) all clean; test fixtures reversed/archived afterward, in
  reverse-chronological order via real reversal calls, never raw SQL. See DECISIONS.md and
  CHANGELOG.md for the full outcome writeups.

**Project foundation is closed as of 2026-07-16 (founder directive).** No new governance
documents, no new planning documents, no architecture redesign, no documentation expansion unless
required by a completed feature. Priority from here forward is implementation.

## In Progress

Nothing currently in progress — Documents Vault (roadmap item 13) is complete and live-verified,
immediately following Tax/VAT Tracking's VAT Summary report (roadmap item 12). Corporate Tax
Provision (item 12's other half) remains explicitly deferred, not in progress, gated on founder/
accountant confirmation.

## Blocked

Nothing currently blocked. Standing operational prerequisite, unrelated to any blocker: each
founder runs `npm run auth:set-password -- "<name>"` once before first real login (passwords are
never set via the API, and never performed by this agent — see DECISIONS.md).

## Next Task (in order)

1. Roadmap item 14, Backup Engine (Tier 2 item 14 — flagged in the roadmap's own text as a
   candidate to move earlier: low complexity but protects irreplaceable live data with zero
   automated backup coverage today) — no gating checkpoint.

   Separately available whenever the founder is ready: Corporate Tax Provision (the deferred half
   of roadmap item 12), gated on an explicit founder/accountant confirmation of the actual
   computation rules before any implementation starts.

## Known Issues

See [`KNOWN-ISSUES.md`](KNOWN-ISSUES.md) for the full tracked list. Currently empty (Open) — the
Docker item and both Phase 1A live-verification bugs are Resolved. See PHASE-1A-RELEASE.md
"Outstanding Known Issues" for the one open item carried forward from the Phase 1A freeze (the
same-money-location concurrent-withdrawal race, not directly tested).

## Progress Detail

Single-number progress across 6 phases would be misleading this early — reported at the level
that's actually informative:

| Scope                                                  | Status                                                                    |
| ------------------------------------------------------ | ------------------------------------------------------------------------- |
| Governance / docs / branding / design system / infra   | Complete                                                                  |
| Phase 1A (Schema, Migration, DB Tests, Service Layer)  | Complete — frozen as `v1.0.0-phase-1a`                                    |
| Phase 1B (Repository Layer)                            | Complete — 215/215 tests, 0 regressions                                   |
| Phase 1C (API platform incl. Founder Login)            | Complete — 245/245 tests, 0 regressions                                   |
| Phase 1D (Event Platform incl. WebSocket transport)    | Complete — 263/263 tests, 0 regressions                                   |
| Phase 1E (Frontend Foundation)                         | Complete — 305/305 tests, 0 regressions                                   |
| Phase 2 Module 1 (Dashboard)                           | Complete — 332/332 tests, 0 regressions                                   |
| Phase 2 Module 2 (Journal Workspace)                   | Complete — 385/385 tests, 0 regressions                                   |
| Phase 2 Module 3 (Money Accounts)                      | Complete — 424/424 tests, 0 regressions                                   |
| Phase 2 Module 4 (Chart of Accounts)                   | Complete — 448/448 tests, 0 regressions                                   |
| Phase 2 Module 5 (Timeline)                            | Complete — 476/476 tests, 0 regressions                                   |
| Phase 2 Module 6 (Financial Reports)                   | Complete — 497/497 tests, 0 regressions                                   |
| Phase 2 Module 7 (Founder Settings)                    | Complete — 504/504 tests, 0 regressions                                   |
| V1 Roadmap item 1 (Rollback Verification Test)         | Complete — 504/504 tests + `verify:rollback` PASS x2                      |
| V1 Roadmap item 2 (Tags)                               | Complete — 286 backend / 253 frontend tests, 0 regressions                |
| V1 Roadmap item 3 (MFA / TOTP)                         | Complete — 305 backend / 261 frontend tests, 0 regressions                |
| V1 Roadmap item 4 (Audit Trail hash-chain + Trace)     | Complete — 341 backend / 270 frontend tests, 0 regressions                |
| V1 Roadmap item 5 (Bank Reconciliation Engine)         | Complete — 377 backend / 280 frontend tests, 0 regressions, live-verified |
| V1 Roadmap item 6 (Client Due)                         | Complete — 416 backend / 293 frontend tests, 0 regressions, live-verified |
| V1 Roadmap item 7 (Vendor Due)                         | Complete — 452 backend / 314 frontend tests, 0 regressions, live-verified |
| V1 Roadmap item 8 (Company Asset Register)             | Complete — 469 backend / 322 frontend tests, 0 regressions, live-verified |
| V1 Roadmap item 9 (Profit & Loss Report)               | Complete — 474 backend / 331 frontend tests, 0 regressions, live-verified |
| V1 Roadmap item 10 (Subscriptions & Renewals Register) | Complete — 497 backend / 354 frontend tests, 0 regressions, live-verified |
| V1 Roadmap item 12 (Client Management & Business Ops)  | Complete — 524 backend / 361 frontend tests, 0 regressions, live-verified |
| V1 Roadmap item 11 (Budgets)                           | Complete — 542 backend / 367 frontend tests, 0 regressions, live-verified |
| V1 Roadmap item 12 (Tax/VAT — VAT Summary report)      | Complete — 544 backend / 372 frontend tests, 0 regressions, live-verified |
| V1 Roadmap item 13 (Documents Vault)                   | Complete — 579 backend / 377 frontend tests, 0 regressions, live-verified |

---

**Previous entry, unchanged below — 2026-08-10 (this session — researched, decisions locked, built,
tested, and live-verified Tax/VAT Tracking's VAT Summary report, roadmap item 12, all in one
continuous round following the founder's locked-decision directive: "Proceed with Roadmap Item 12
using the simplest V1 scope." Researched first per explicit instruction not to infer any tax rate,
VAT rule, or
accounting treatment from general knowledge — reviewing the Architecture Blueprint's scope table,
Chart of Accounts, Business/Revenue Rules (BR-15, RV-08), M14's module-diagram mention, the
Development Specification's §1.3 schema sketch, existing Client Due/Vendor Due code, DECISIONS.md's
prior VAT entries, and the existing Invoice print/detail UI before writing any code: found the flat
5% VAT rule on Client Invoices was already fully built and live since 2026-07-23 (nothing to
rebuild); found Vendor Bills, Office Expenses, Assets, and Subscriptions all explicitly carry no VAT
by the same prior founder decision; found the `2300 VAT Payable` and `2400 Corporate Tax Provision`
GL accounts were both seeded but only `2300` had ever been posted to; found no VAT Summary report or
tax-provision tracker existed anywhere despite both being named in the Architecture's own reporting
list; found the Corporate Tax rate (27.5% post-tax-holiday) was mentioned exactly once, with zero
computation/timing/mechanics detail. Reported a 10-point research report answering the founder's own
numbered questions plus A–F (locked requirements, already implemented, minimum scope, genuine
ambiguities marked UNDEFINED, features to defer, recommended simplest approach) — explicitly
flagging Corporate Tax Provision's computation rule as needing founder/accountant confirmation, per
the roadmap item's own stop-condition language, rather than inferring one. Founder locked the
narrowest of the options presented (2026-08-10, see DECISIONS.md's three new entries): Corporate Tax
Provision deferred entirely, no rate/timing/formula/automation invented; VAT scope stays
Client-Invoice-only, the existing rule reused exactly as-is; VAT Summary report defined minimally (a
date range, VAT collected in period, current VAT Payable balance); VAT remittance deferred. Built
`ReportServiceImpl.getVatSummary` — no migration, no new posting logic, reusing
`BalanceEngine.getAccountMovementForPeriod`/`getAccountBalance` exactly as the P&L Report and Trial
Balance already do — plus one frontend page, `/reports/vat-summary`, following the Profit & Loss
Report's own structure line-for-line (date-range inputs, `StatCard`s, CSV export, print). 2 new
backend + 5 new frontend tests, 544 backend / 372 frontend passing, 0 regressions.

Live-verified in a real authenticated browser session (the same hand-minted `RefreshToken`
technique, never a password): created a real Client → Deal → Invoice (৳1,000 subtotal, non-exempt)
→ Receipt flow through the existing UI, confirmed the Invoice correctly showed VAT (5%) = ৳50.00 and
Total = ৳1,050.00, recorded the Receipt against a freshly funded Money Account, then confirmed the
VAT Summary report showed exactly ৳50.00 collected and ৳50.00 VAT Payable balance for the current
month — and ৳0.00 collected (balance unchanged at ৳50.00) once the date range moved to a prior
month, correctly separating period movement (`getAccountMovementForPeriod`) from since-inception
balance (`getAccountBalance`). Verified CSV export triggers a real download and Print calls
`window.print()`. Verified dark mode and a 375px mobile viewport (no horizontal overflow). Along the
way, confirmed a pre-existing reversed fixture entry from the Client Management round correctly
nets to zero in the VAT Payable baseline before this round's own live-verification activity began.
**No bugs found in the new feature.** **One pre-existing, unrelated bug found and fixed** during
this round's own regression `npm run typecheck`: the Budgets round's `BalanceEngine` test fake
(`test/services/budget-service/budget.service.test.ts`) was missing a `getMoneyAccountBalance` stub
— invisible to `vitest run` (Vitest's type-checking is lenient enough that the suite still passed
18/18), caught only by the separate `tsc -p tsconfig.test.json` step; fixed with a one-line stub
addition. No migration needed (`prisma migrate diff` confirmed no schema drift — the same 12
migrations as the Budgets round); `verify:audit-trail` PASS (1,234 rows, unbroken); `audit:db` PASS
(9 passed, 1 pre-existing unrelated warning, 0 failed); test fixtures (1 client, 1 deal, 1 invoice, 1
receipt, 1 money account, 2 journal entries) reversed/archived afterward, in reverse-chronological
order via real reversal calls, never raw SQL. Roadmap item 12 is genuinely Complete for its VAT
Summary scope, meeting the same live-verification bar as every other item in the table above — its
Corporate Tax Provision half remains explicitly deferred, not silently dropped. Next: roadmap item
13, Documents Vault (no gating checkpoint); Corporate Tax Provision remains available separately
whenever the founder provides the required confirmation.)

**Last Updated:** 2026-08-10 (this session — researched, decisions locked, built, tested, and
live-verified Documents Vault, roadmap item 13, all in one continuous round following the founder's
locked-decision directive: "Proceed with Documents Vault — SIMPLE V1 ONLY." Researched first per
instruction, reviewing the Architecture Blueprint §23 (DM-01 through DM-05), the module diagram's M13
label, BK-05's vault/Asset-Register backup coupling, the Development Specification's §1.9 `documents`
schema sketch, the already-registered-but-only-once-used `@fastify/multipart` plugin (Bank
Reconciliation's statement import), the pre-built-but-unused `apiUpload` SDK primitive, `EntityTag`'s
polymorphic `entityType`/`entityId` pattern, and Client Management's own explicit "Documents/
attachments... owned entirely by Documents Vault, item 13" deferral, before writing any code: found
no durable file storage existed anywhere in this codebase (Reconciliation's own upload reads a file
into memory and discards it, never persisting to disk); found `EntityTag` was the exact reusable
precedent for the polymorphic entity-attachment pattern the schema sketch already called for; found
real PDF generation/e-signature were already explicitly separated to a different roadmap item
(Export/Accountant Pack) by the Client Management round's own decision. Reported a 14-point research
report answering the founder's own numbered questions plus A–F; founder locked the simplest of the
options presented (2026-08-10, see DECISIONS.md's two new entries): local disk only, no S3/AWS/
Cloudinary; 10 MB max, a strict extension+MIME allowlist; drag-and-drop and click-to-browse only; no
unclassified-uploads inbox; checksum/version fields stored but no version-history UI; UI on Client/
Deal/Invoice/Vendor/Bill/Office Expense/Asset, Journal Entry backend-only; the existing
`requireFounder` gate only. Built `documents` (one new table, purely additive, mirroring `EntityTag`'s
own polymorphic pattern exactly) and `lib/document-storage.ts` — a strict allowlist that rejects
`.exe`/`.bat`/`.cmd`/`.sh`/`.js` (and every other unlisted type) by construction, plus a mismatched
extension/MIME pair like a renamed `.exe`, and a storage key always server-generated, never the
founder-supplied filename, so there is no path-traversal surface. `DocumentServiceImpl` injects only
the real disk-I/O functions (`DocumentFileStorage`) — the same "inject the one I/O boundary, fake it
in tests" discipline every other service already uses — while checksum/validation stay plain,
directly-called pure functions. Reused the already-registered `@fastify/multipart` plugin with a
per-route 10 MB limit override, not a global config change. Frontend: a generic `DocumentList`/
`UploadDocumentDialog` pair mirroring `EntityTagPicker`'s own "drop into any detail page" precedent
exactly, wired into six detail pages plus a per-row dialog on the Office Expenses register (which has
no detail page of its own). 35 new backend tests (22 pure allowlist/checksum tests, 13 service-layer
tests against a fake `DocumentFileStorage`) + 5 new frontend tests, 579 backend / 377 frontend
passing, 0 regressions.

Live-verified in a real authenticated browser session (the same hand-minted `RefreshToken`
technique, never a password): created a real Client, uploaded a real PDF through the UI (a
`DataTransfer`/`File` construction simulating the same file-input state a native drag-drop or
click-to-browse populates), confirmed it listed correctly (File/Type/Date/Size/Uploaded By/Action —
exactly the founder's own table mockup), confirmed the physical file existed on disk under a
server-generated UUID name (never the original filename) and its stored `fileChecksum` matched a
fresh sha256 of the actual disk bytes. Confirmed Download round-trips correctly (200 OK,
`Content-Disposition: attachment`). Confirmed uploading a `.exe` is rejected with a clear, specific
error and never touches disk. Confirmed Archive requires `ConfirmDialog` confirmation, removes the
row from the default list, and — critically — never deletes the DB row or the physical file (DM-05:
7-year minimum retention, archived, never deleted; both directly verified afterward). Confirmed the
Office Expense dialog-based integration renders and behaves identically to the full-page
integrations. Verified dark mode and a 375px mobile viewport (no horizontal overflow). **No bugs
found.** `verify:rollback` (13 migrations), `verify:audit-trail` (1,293 rows, unbroken), `audit:db`
(9 passed, 1 pre-existing unrelated warning, 0 failed) all clean; test fixtures (1 client, 1 archived
document) archived afterward via the real service — Documents Vault never posts to the ledger, so
unlike every prior round there was nothing to reverse via `JournalPostingService` this time. Roadmap
item 13 is genuinely Complete, meeting the same live-verification bar as every other item in the
table above. Next: roadmap item 14, Backup Engine (no gating checkpoint); Corporate Tax Provision
remains available separately whenever the founder provides the required confirmation.)

**Previous entry, unchanged below — 2026-08-10 (Budgets, roadmap item 11. Researched first per
instruction, reviewing Architecture §16,
the Development Specification's §1.8 schema sketch, existing budget-related schema/services/routes
(none existed), Dashboard/Reports integration points, and existing UI patterns before writing any
code: found only 5 architecture rules total (BUD-01 through BUD-05), EX-07's "nudge, don't block"
constraint, and AI-02's Future Version deferral of BUD-05's AI-feed half. Reported a concise 5-point
research report (required scope, reusable capability, minimum changes, three flagged ambiguities
with this agent's own recommendation for each, six tempting-but-unnecessary deferrals); founder
locked all three using this agent's own recommendations (2026-08-10, see DECISIONS.md's two new
entries): one `Budget` row per EXPENSE category per calendar month, no recurring/auto-copy-forward/
templates; a single `/budgets` page combining the Register and Budget-vs-Actual views, no separate
report page; fixed 90%/100% thresholds, never configurable, never blocking a posting. Built
`budgets` (one new table, purely additive migration) and `BudgetServiceImpl` (plain CRUD, no unit of
work, mirroring `DealServiceImpl`) whose `used`/`remaining`/`usedPercentage`/`status` are never
stored, always computed live via `BalanceEngine.getAccountMovementForPeriod` — the exact primitive
the Profit & Loss Report already uses for bounded-period movement, so no new balance primitive was
written. `budget.created`/`.updated`/`.archived` were added to the Event Catalog and the Audit
Trail chain subscriber's allowlist, matching every prior founder-caused-action module. Frontend: one
page, `/budgets`, `BudgetTable` with a private inline progress bar (not a new Design System
component) and a status `Badge`, `CreateBudgetDialog`, and an amount-only `EditBudgetDialog`
following the `RenameTagDialog`/`RenameMoneyAccountDialog` nullable-parent-state precedent exactly.
18 new backend tests + 6 new frontend tests, 542 backend / 367 frontend passing, 0 regressions.

Live-verified in a real authenticated browser session (the same hand-minted `RefreshToken`
technique, never a password): created two Budgets through the UI (Facilities and Office Expenses,
August 2026); posted real ledger activity via the Transaction Engine directly (a Capital
Contribution funding a fresh test Money Account, then two expense-shaped postings to `6900`) and
confirmed the Office Expenses Budget's Used/Remaining/status updated live and correctly through
every threshold — ৳0/0% (OK, "On track") → ৳950/95% (WARNING, "Near limit") → ৳1,100/110%
(EXCEEDED, "Over budget", negative Remaining rendered with a leading minus) — with the overage
posting never blocked, confirming EX-07 ("nudge, don't block") live, not just by code review.
Verified Edit (amount-only) and Archive (with `ConfirmDialog` confirmation) both work end-to-end,
and that the duplicate-budget-for-same-category-and-month rejection surfaces correctly in the
dialog's `Alert`. Verified dark mode (status badge contrast) and a 375px mobile viewport (no
horizontal overflow). Along the way, confirmed a pre-existing reversed fixture entry from the
Client Management round correctly nets to zero in the "Used" figure — direct proof the live
computation reads real net ledger state via `entryDate`-bounded aggregation, not a naive sum of
everything ever posted to the category. **No bugs found this round.** `verify:rollback` (12
migrations), `verify:audit-trail` (1,178 rows, unbroken), `audit:db` (9 passed, 1 pre-existing
unrelated warning, 0 failed) all clean; test fixtures (2 budgets, 1 money account, 3 journal
entries) reversed/archived afterward, in reverse-chronological order via real reversal calls, never
raw SQL. Roadmap item 11 is genuinely Complete, meeting the same live-verification bar as every
other item in the table above. Next: roadmap item 12, Tax / VAT Tracking, gated on a founder/
accountant confirmation of the actual computation rules.)

**Previous entry, unchanged below — 2026-08-09 (Client Management & Business Operations, roadmap
item 12. Researched, decisions locked, built, tested, and live-verified, all in one continuous
round following the founder's explicit go-ahead: "Proceed with the approved implementation
plan... Follow the project's standard workflow: research/confirm → implement → test → live verify
→ cleanup → governance sync → commit." Built out of the roadmap's own recommended sequence order
(which placed this item after Budgets/Tax-VAT) by that explicit instruction, not a silent
reordering. Built `Deal` and `OfficeExpense` (purely additive migration, no reference-number
counter for Deal since none was ever requested) plus additive columns on Client/Invoice/
InvoiceLine/Receipt. `OfficeExpense` posts atomically via a new `OfficeExpenseUnitOfWork`,
mirroring Asset/Subscription's own precedent and self-mapping `postWithinTransaction` errors —
learned directly from the Subscriptions round's identical BR-19-as-500 gap. `getClientActivity` is
fully live-derived (no new event-log table, no subscriber) — a stronger reading of "never a second
data store" than a persisted-but-scoped log would have been. Frontend: one reusable `<BrandLogo>`
component (Login/App Shell/Invoice print), expanded Client profile + search, a new Deal workspace
(invoices are now created from a Deal's own page, never directly from Client, matching the
founder's explicit Find Client → Open Client → See Deal → See Invoice flow), itemized Qty/Unit
Price on invoice lines (auto-filling Amount), Method/Note on Receipts, a printable
`InvoicePrintView` (`window.print()` only, no PDF library — that decision stays with the deferred
Export/Accountant Pack item), and a new Office Expense Register page. 27 new backend + 20 new
frontend tests = 524 backend / 361 frontend passing, 0 regressions.

Live-verified in a real authenticated browser session (the same hand-minted `RefreshToken`
technique, never a password): the full Client → Deal → Invoice → partial Receipts → PAID → Deal
Completed flow, Tags attached to a Client for the first time, Client search matched by email
substring, Print's rendered DOM content and the logo asset both confirmed loaded (not broken), an
Office Expense's journal entry confirmed as exactly `Dr 6900 Office Expenses / Cr Money GL`,
Dashboard/P&L reflected the new activity correctly, and the Login page's logo confirmed. **Two real
bugs found and fixed this round**, both only reachable via a genuine multi-step browser session,
never by unit tests with synthetic pre-set timestamps: (1) Client Activity sorted same-day payments
before the Deal/Invoice that created them, because `Receipt.receivedDate` (a date-only accounting
field, always midnight) was mixed into the same "newest first" sort as full-timestamp
`createdAt` fields — fixed by sorting/stamping payment activity on `Receipt.createdAt` instead,
leaving every financial calculation on `receivedDate` completely untouched. (2) Client Activity
summaries double-prefixed their own type label (e.g. "Deal created: Deal created: Website
Rebuild") — fixed by deleting the redundant frontend label map and rendering the backend's
already-complete `summary` string verbatim. **Also found and fixed during this round's own
test-suite verification, unrelated to this feature's own code:** a stray, never-reversed Capital
Contribution + Expense pair left over from the Subscriptions & Renewals Register round
(2026-07-31) was inflating the shared dev database's founder-capital baseline by ৳1,000, breaking 9
pre-existing tests across 7 unrelated files (Trigger 3, Equity Engine, Balance Engine, Transaction
Engine, an Audit Trail ordering test) — reversed via the real `JournalPostingService`, restoring
the documented pristine baseline; `api-integration.test.ts`'s hardcoded Chart-of-Accounts count was
also updated 35→36 to account for this round's own new `6900 Office Expenses` account.
`verify:rollback` (11 migrations), `verify:audit-trail` (1,067 rows, unbroken), `audit:db` (9
passed, 1 pre-existing unrelated warning, 0 failed) all clean; test fixtures (1 client, 1 deal, 1
invoice, 2 receipts, 1 office expense, 1 money account) reversed/archived afterward, in
reverse-chronological order via real reversal calls, never raw SQL. Roadmap item 12 is genuinely
Complete, meeting the same live-verification bar as every other item in the table above. Next:
roadmap item 11, Budgets.)

**Previous entry, unchanged below — 2026-07-31 (Subscriptions & Renewals Register, roadmap item 10. Researched first per instruction, reviewing Architecture §15,
the Development Specification, Client Due, Vendor Due, Asset Register, Journal Engine, Balance
Engine, Event Platform, Audit Trail, Dashboard, Timeline, Report Service, and the Policies table
before writing any code: found no scheduler/cron infrastructure exists anywhere in this codebase;
`recordSubscriptionPayment` already existed live, structurally identical to how
`recordAssetConversion` predated Asset Register; `Policy` had never been read by any Service Layer
consumer. Reported all of it; founder resolved seven open questions explicitly — see DECISIONS.md's
6 new entries: Vendor is optional; the reminder is V1 in-app only, no Email/Push/SMS; the reminder
window is a new Policy, `subscription_reminder_window_days` (default 14); the Subscription Register
becomes the sole canonical renewal workflow, the old free-text flow fully removed (mirroring Asset
Register's own precedent, not Vendor/Client Payment's); cycles are a fixed Monthly/Quarterly/Yearly
enum; no status enum, "Lapsed" computed live from `nextRenewalDate`; every renewal creates a linked
history record. Built `RecurringCycle`/`RecurringItem`/`RecurringItemRenewal` (purely additive), the
reminder-window Policy as `PolicyRepository`'s first real Service Layer consumer, and a
`SubscriptionServiceImpl` whose `markRenewed` is genuinely atomic with its journal entry via a new
`SubscriptionUnitOfWork` (journal post, renewal-history row, `nextRenewalDate` advancement, in that
write order). `addCycle` clamps to the target month's own last day and always advances from the
subscription's own prior date, never "today." The old free-text workflow was removed outright
across 12 files. **Found and fixed a genuine bug this round:** BR-19 rejections on `markRenewed`
were reaching the HTTP layer as a generic 500 instead of 422, because
`JournalPostingService.postWithinTransaction()` deliberately never maps raw database errors itself
— fixed here; the identical, still-unfixed gap was found in `VendorDueServiceImpl.recordPayment`
and flagged as a separate follow-up rather than expanding this round's scope. Full API/DTOs/SDK and
a two-page frontend (Subscriptions list with live "Due Soon"/"Lapsed" badges, Subscription detail
with Mark as Renewed/Archive/renewal history) plus a Dashboard "Renewals Due" widget mirroring
Recent Activity's own preview-plus-view-all shape. Live-verified in a real authenticated browser
session — the same hand-minted `RefreshToken` technique, never a password: confirmed the old
Subscription Payment entry is genuinely gone from the New Entry picker; registered a subscription,
confirmed "Due Soon" showed immediately; funded a fresh Money Account via a real Capital Investment;
Marked it as Renewed, confirming the posted journal entry's exact 2-line `EXPENSE` shape, the
renewal history row, and `nextRenewalDate` advancing exactly one month; confirmed the Dashboard's
Money Snapshot/This-Month P&L/Renewals Due widgets all updated consistently and the renewed
subscription correctly dropped out of "due soon"; confirmed Archive preserved renewal history. 27
new backend tests + 24 new frontend tests, net of removing the old workflow's own tests, 497
backend / 354 frontend passing, 0 regressions. `verify:rollback` (10 migrations), `verify:ledger`,
`verify:audit-trail` (779 rows, unbroken) all clean; test fixtures left in the shared dev database
in their natural end state (archived). Roadmap item 10 is genuinely Complete, meeting the same
live-verification bar as every other item in the table above. Next: roadmap item 11, Budgets.)

**Previous entry, unchanged below — 2026-07-30 (Profit & Loss Report, roadmap item 9. Researched
first per instruction, reviewing Architecture §26, the existing Trial Balance implementation,
Financial Calculation Service, Balance Engine, Journal Engine, Timeline, Dashboard, Report Service,
and the existing CSV/Print infrastructure before writing any code: found Architecture §26 itself
has no worked example or rule numbers, unlike most other sections; every existing balance method
computes since-inception or as-of-a-point, never a bounded period movement; and, the
highest-leverage finding, the Profit/Loss Allocation sweep (§7.3), described as "real-time,
continuous... on every revenue/expense posting," has no caller anywhere in the live system —
`EquityEngine.allocateProfitOrLoss` is fully built and unit-tested but is dead code. Reported all of
it; founder resolved six open questions explicitly — see DECISIONS.md's 4 new entries: the report is
computed directly from Revenue/Expense/Other movements, never from Profit Share balances, `3900 P&L
Summary (Clearing)`, or the sweep, keeping it completely independent of that still-deferred
mechanism; structure is Revenue / Expenses / Operating Profit / Other Income / Other Expense / Net
Profit, `3900` unconditionally excluded; "P&L by Client" deferred, V1 covers overall P&L plus
GL-account classification only; default period is the current calendar month, any custom period
selectable; Trend/YoY deferred, no charting library introduced; a Dashboard widget reuses the exact
same calculation as the report, never a duplicate. Built `BalanceEngine.getAccountMovementForPeriod`
(the same debit/credit-normal sign convention as `getAccountBalance`, scoped by an `entryDate`
range instead of since-inception, built entirely on the existing `aggregateDebitCredit` primitive)
and `ReportServiceImpl.getProfitAndLoss` (per-account classification mirroring `getTrialBalance`'s
own pattern, OTHER accounts bucketed into Other Income/Other Expense by their own per-period sign —
the same "abnormal but valid position" convention `getTrialBalance` already uses, so a future OTHER
account classifies correctly with zero code changes and no hardcoded income-vs-expense list). No
new migration — a pure read-side addition. Full API/DTOs/SDK and a report page (required date-range
picker defaulting to the current calendar month, CSV export and Print reusing existing
infrastructure verbatim) plus a Dashboard "This Month" widget calling the identical endpoint/hook —
no second calculation, no new backend route for the widget. Live-verified in a real authenticated
browser session — the same hand-minted `RefreshToken` technique, never a password: posted a real
Income and Expense, confirmed the report showed the exact expected Revenue/Expenses/Operating
Profit/Net Profit figures, confirmed the Dashboard widget showed identical figures (proving the
shared-calculation requirement), confirmed a custom date range with no activity correctly refetched
to all-empty, and confirmed Export CSV and Print both worked. No service bugs found this round. 20
new backend tests + 12 new frontend tests, 474 backend / 331 frontend passing, 0 regressions.
`verify:rollback` (9 migrations), `verify:audit-trail` (666 rows, unbroken), `audit:db` (9 passed, 1
pre-existing unrelated warning, 0 failed) all clean; test fixtures reversed/archived afterward,
development database confirmed pristine. Roadmap item 9 is genuinely Complete, meeting the same
live-verification bar as every other item in the table above. Next: roadmap item 10, Subscriptions
& Renewals Register.)

**Previous entry, unchanged below — 2026-07-27 (Company Asset Register, roadmap item 8,
Register, roadmap item 8. Researched first per instruction, reviewing the Architecture, Development
Specification, existing Asset-related accounts, Journal/Transaction Engine, Audit Trail, Event
Platform, Tags infrastructure, Timeline, Dashboard, Report Service, and Documents Vault roadmap
before writing any code: found Architecture §13 has only five rules; `recordAssetConversion`
already existed live since Phase 1A with its own code comment anticipating exactly this Phase 2
wrapping; no scheduler/cron infrastructure exists anywhere for AS-04's "auto-post," and the
Development Specification places depreciation in Phase 4; `EntityTagPicker` had never been consumed
by a real page. Reported all of it; founder resolved seven open questions explicitly — see
DECISIONS.md's 6 new entries. Built `Asset` (the first migration in this project to extend a live
enum — `ASSET_DISPOSAL` added to `JournalEntryType`, whose rollback does the standard Postgres
rename-recreate-swap dance), two new accounts (`6800 Loss on Asset Disposal`/`7100 Gain on Asset
Disposal`, typed opposite to satisfy `BalanceEngine.isDebitNormal`), and an `AssetRegisterService`
whose `acquireAsset`/`disposeAsset` are both genuinely atomic with their journal entries via a
shared `AssetUnitOfWork` — deliberately one unit of work serving both operations, since they share
the identical "one transaction, one journal post, one repository write" shape. The old standalone
Asset Conversion workflow was deleted outright across ~12 files, not hidden, so ledger and register
cannot diverge. Full API/DTOs/SDK/two-page frontend — no new Dashboard widget needed, since the
Money Snapshot's existing figure already reflected every acquisition/disposal live.
`EntityTagPicker` got its first real production usage. Live-verified in a real authenticated
browser session — the same hand-minted `RefreshToken` technique: acquired an asset, confirmed the
2-line `ASSET_CONVERSION` posting, disposed it at a gain, confirmed the 3-line `ASSET_DISPOSAL`
posting and the Dashboard's exact ৳500.00 net-worth increase, confirmed double-dispose rejection at
both the UI and service level, and confirmed the tag filter genuinely filters. No service bugs
found this round. 20 new backend tests + new frontend tests, 469 backend / 322 frontend passing, 0
regressions. Found and fixed two pre-existing test fragilities exposed by this round's own live
verification, not caused by new logic: a hardcoded account-count assertion, and five
absolute-founder-capital-balance assertions across `equity-engine`/`balance-engine`/
`transaction-engine`/`trigger-3`/the scenario library — fixed by reversing this round's own funding
Capital Contribution (restoring the shared dev database's baseline exactly, the simpler and more
targeted fix over patching five more files) plus rewriting
`asset-register.atomicity.test.ts`'s own equivalent absolute assertion to a before/after delta.
`verify:rollback` (9 migrations), `verify:audit-trail` (622 rows, unbroken), `audit:db` (9 passed,
1 pre-existing unrelated warning, 0 failed) all clean; test fixtures reversed/archived afterward,
development database confirmed pristine. Roadmap item 8 is genuinely Complete, meeting the same
live-verification bar as every other item in the table above. Next: roadmap item 9, Profit & Loss
Report.)

**Previous entry, unchanged below — 2026-07-23 (Vendor Due, roadmap item 7, implementation round.
Researched first per instruction, explicitly reviewing the existing Client Due implementation
before writing any code: found Architecture §14.2 has no BR-10-equivalent fixed payment term for
bills, no DU-03-equivalent overdue rule, and no VAT rule of any kind for vendor bills; the
Development Specification's `bills` schema sketch has no `due_date` field at all. Reported all of
it; founder resolved every open question explicitly — see DECISIONS.md's 6 new entries. The shared
due/aging/status-badge/dashboard-widget infrastructure was extracted from Client Due and
regression-tested BEFORE any Vendor Due code was written; repositories, CRUD services, and
unit-of-work classes stayed deliberately separate, per the founder's own explicit instruction.
Built `Vendor`/`Bill`/`BillLine`/`Payment`, Trigger 9 (BILL numbering, mirroring Trigger 8's exact
shape), and a `VendorDueService` whose `recordPayment` is genuinely atomic with its journal entry
via a new, narrowly-scoped `PaymentUnitOfWork` — deliberately separate from `ReceiptUnitOfWork`,
matching the founder's explicit "keep... UnitOfWork separate" instruction. A Payment posts exactly
2 ledger lines (no VAT line, unlike a Receipt's up-to-3) and, unlike a Receipt, is a genuine
outflow that can be rejected by the Two-Check Rule (BR-19) — proven by its own dedicated
live-database test. Full API/DTOs/SDK/three-page frontend/Dashboard widget built on the now-generic
`DueWidget`. Live-verified in a real authenticated browser session — the same hand-minted
`RefreshToken` technique the Client Due round established: every step of the real flow (create
vendor → create bill with founder-supplied due date → record payment → verify the posted journal
entry's exact 2-line EXPENSE shape → watch status transition live → confirm the Dashboard showed
both Due widgets side by side) worked correctly on the first fully-formed attempt, no service bugs
found. 36 new backend tests + new frontend tests, 452 backend / 314 frontend passing, 0
regressions. `verify:rollback` (8 migrations), `verify:audit-trail` (453 rows, unbroken),
`audit:db` (9 passed, 1 pre-existing unrelated warning, 0 failed) all clean; test fixtures
reversed/archived afterward, development database confirmed pristine. Roadmap item 7 is genuinely
Complete, meeting the same live-verification bar as every other item in the table above.)

**Previous entry, unchanged below — 2026-07-23 (Client Due, roadmap item 6, implementation round.
Research found the Development Specification's own §14.1 schema sketch substantially larger than
the roadmap item's summary, and a genuine ambiguity over whether invoices post to the ledger at
invoice time or receipt time; founder resolved both, plus five more explicit decisions (VAT rate,
invoice numbering, receipt atomicity, gateway-fee scope) — see DECISIONS.md's 6 new entries. Built
`Client`/`Invoice`/`InvoiceLine`/`Receipt`, Trigger 8 (BR-05 numbering), and a `ClientDueService`
whose `recordReceipt` is genuinely atomic with its journal entry via a new, narrowly-scoped
`ReceiptUnitOfWork` — this was the founder's own explicit, forceful requirement ("do not split
these into separate workflows"), directly motivated by the balance-mismatch bug found in last
round's Reconciliation live-verification. Full API/DTOs/SDK/three-page frontend/Dashboard widget.
Live-verified in a real authenticated browser session — since this agent never sets a founder's
real password, a genuine `RefreshToken` row was minted directly (extending the MFA/Reconciliation
rounds' hand-minted-access-token precedent to a full interactive session): every step of the real
flow (create client → create VAT invoice → record receipt → verify the posted journal entry's
proportional split → watch status transition live → confirm the Dashboard widget) worked correctly
on the first fully-formed attempt, no service bugs found. 34 new backend tests + 13 new frontend
tests, 416 backend / 293 frontend passing, 0 regressions. `verify:rollback` (7 migrations),
`verify:audit-trail` (370 rows, unbroken), `audit:db` (9 passed, 1 pre-existing unrelated warning, 0
failed) all clean; test fixtures reversed/archived afterward, development database confirmed
pristine. Roadmap item 6 is genuinely Complete, meeting the same live-verification bar as every
other item in the table above.)

**Previous entry, unchanged below — 2026-07-23 (Bank Reconciliation Engine, roadmap item 5,
implementation round. Researched first per instruction, found and reported a real planning gap
(BR-04/BR-07/BR-16) and four real matching-rule ambiguities rather than guessing either; founder
resolved all of it explicitly — see DECISIONS.md. Implemented backend (matching engine, correction
math, a service that never writes to the ledger directly — every correction routes through the
existing Journal Posting Service/Transaction Engine), API, and a three-page frontend. This entry was
deliberately not marked complete at the time: Docker/Postgres was unreachable for the entire round,
so the migration was prepared but never applied, and nothing in the module had been proven against a
real database or a real browser. Live-verified and completed 2026-07-23 — see the entry above.)

**Earlier entry, unchanged below — 2026-07-20 (MFA / TOTP, roadmap item 3, researched then built
and verified; see the DECISIONS.md entries for the full reasoning and rollout policy. Full
interactive click-through of enroll/TOTP/disable was not live-browser-verified — this agent does
not set a founder's real password by standing policy, and neither founder has one set yet — the
live-DB integration test (`test/api/mfa-flow.test.ts`) exercises the identical real HTTP flow
against the real database instead.)

**Earlier entry, unchanged below — 2026-07-19 (Phase 2 Module 7, Founder Settings, built and
verified: the final Phase 2 module. Researched the Founder Service, Founder Repository, routes,
DTOs, and Auth Service before writing any code, per explicit founder instruction not to assume
update functionality exists. Confirmed no founder update/edit endpoint, no password-change API
endpoint (CLI-only by a locked, documented decision — DECISIONS.md), no company-information
endpoint, no session-list endpoint, no audit-log query endpoint, and `founder.updated` is a dormant
event type declared but never published — none of this blocked the module, since every feature
built is backed by an existing contract. Replaced the `/founders` placeholder with `/settings`: a
personal profile/account page for the currently signed-in founder (via `useAuth()`), not a
directory of both founders (Dashboard's Founder Equity widget already covers that side-by-side
comparison). Three sections: Profile (name), Equity Summary (the exact same plain-language labels
and `useFounderProfile()` source as the Dashboard widget — nothing here computes a balance of its
own), and Account & Security (an honest informational note that password changes are CLI-only, plus
Sign Out). No profile editing, no password form, no company settings, no session list, no audit
log — none of it is backed by a real endpoint, so none of it was built. Deleted
`placeholder-page.tsx` and the old `founders-page.tsx` — the last Phase 1E platform stub in the
app; every protected route now renders a real business screen. 7 new frontend tests, 504/504 total
passing (267 backend + 237 frontend), 0 regressions. Live-verified in a real authenticated browser
session against the real backend: the settings page renders the signed-in founder's real name and
real equity figures, the old `/founders` path now correctly 404s, and the nav's "Settings" link
resolves to `/settings`. Responsive verified clean at 375px. Keyboard verified: real Tab order
through nav → theme toggle → header Sign out → page Sign out, no traps. Zero DB writes this round
(a purely read-only module) — no reset needed.

**Phase 2 Module 1-7 (Dashboard, Journal Workspace, Money Accounts, Chart of Accounts, Timeline,
Financial Reports, Founder Settings) is complete, tested, and live-verified — 504/504 tests
passing. A full documentation reconciliation ran 2026-07-19, before RC1, producing
[`VERSION-1-FEATURE-COVERAGE.md`](VERSION-1-FEATURE-COVERAGE.md) and
[`V1-IMPLEMENTATION-ROADMAP.md`](V1-IMPLEMENTATION-ROADMAP.md) (an 18-item, tiered,
dependency-ordered plan for everything still DEFERRED/PARTIAL). The founder approved the roadmap
and directed: "Follow the roadmap exactly." Items 1-4 are now complete — Rollback Verification
Test, Tags (Architecture §20), MFA/TOTP (Architecture §24 SEC-02), and Audit Trail hash-chain +
Trace (Architecture §22 AT-02/AT-05, see the 2026-07-20 entries above): 341 backend / 270 frontend
tests passing, 0 regressions, `npm run verify:rollback` covering all 5 migrations,
`npm run verify:audit-trail` PASS against the real database. 14 roadmap items remain, next up the
Bank Reconciliation Engine. The project is still NOT YET Feature Complete against the Architecture's
full locked V1 scope — that is expected and being worked through the roadmap, one founder-directed
item at a time, not a gap requiring immediate alarm.**
