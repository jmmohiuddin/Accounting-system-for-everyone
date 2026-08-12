# NIMIKH FOS — VERSION 1 IMPLEMENTATION ROADMAP

**Produced by founder directive (2026-07-19), immediately after the V1 documentation
reconciliation.** This is a planning document only — **no code was written or changed to produce
it.** It takes every DEFERRED / PARTIAL-remainder item from
[`VERSION-1-FEATURE-COVERAGE.md`](VERSION-1-FEATURE-COVERAGE.md) §3 and turns it into an ordered,
scoped implementation plan.

**Grouping note:** each remaining Architecture module is listed once as a single feature entry.
Its own Dashboard widget(s) and report(s) are folded into that entry's Frontend/Backend work rather
than listed separately, since they have no independent existence — per DW-02, "no widget
introduces new data." The two genuine exceptions are **Financial Health Score** and **AI Insights**,
which are rollups that consume several other modules' data and therefore cannot be folded into any
single parent feature.

---

## Tier 1 — Critical for V1

Closes the two remaining Phase-1-scope gaps (MFA, audit integrity) and finishes the Dev Spec's
actual Phase 2 (Client Due, Vendor Due, Asset Register — Money In/Out and Timeline are already
done), plus the reconciliation engine a live financial system needs to be trustworthy. Tags is
included here, not because it is independently critical, but because §13.5 makes it a direct
dependency of Asset Register's full spec.

### 1. Tags (Architecture §20, cross-cutting) — ✅ DONE (2026-07-19)

- **Backend:** `tags` + `entity_tags` tables and migration (polymorphic join — already
  acknowledged in `KNOWN-ISSUES.md` as permanently without a DB-level FK, an accepted tradeoff, not
  a new decision to make); generic tag CRUD service; a reusable "attach/detach tag to entity"
  service method other modules call into, never duplicate.
- **Frontend:** tag management UI (create/rename/recolor/delete), a reusable tag-picker component,
  tag filter chips wherever lists already have filters (Timeline, Journal, and later Asset
  Register).
- **Complexity:** Low.
- **Dependencies:** None — can start immediately.
- **Risks:** Low. The one known tradeoff (no DB-level FK on `entity_tags`) is already documented
  and accepted, not a new risk surfacing here.
- **Suggested order:** First. Nothing below needs it urgently except Asset Register, but it is
  cheap enough that doing it first removes it as a blocker later rather than retrofitting it.
- **Outcome:** Built exactly to spec, with two deliberate scope decisions. (1) **No color field** —
  the Dev Spec's own schema list (`tags (id, name, archived_at)`) has no color, so none was added;
  the "recolor" word in this roadmap's own original entry above was speculative and turned out not
  to match the locked spec. (2) **No attachment UI on any existing entity** — the founder's
  directive for this item was explicit that Tags is infrastructure for future modules (Asset
  Register, Documents Vault, Client/Vendor Due), none of which exist yet; forcing tag-picker UI
  onto an existing, never-specified-as-taggable entity (Money Accounts, Journal, Timeline) would
  have been exactly the kind of invented scope the directive warned against. What shipped: a full
  Tag vocabulary management page (`/tags` — create/rename/archive, TAG-02's 8-tag starter set
  seeded), the generic `entity_tags` attach/detach API (proven with a synthetic entity type in both
  backend and frontend tests, never a real one), and a reusable `EntityTagPicker` component ready
  for the first real consumer to import. 6 new backend endpoints, 5 new events, 20 new backend
  tests, 18 new frontend tests, 0 regressions (286 backend / 253 frontend total).

### 2. MFA / TOTP (Architecture §24, SEC-02) — ✅ DONE (2026-07-20)

- **Backend:** add TOTP secret + enabled-flag storage to `Founder` (or a small companion table),
  enrollment/verify/disable endpoints, recovery codes, and a change to the login flow so a token
  issued after password auth is provisional until a second factor is verified (`mfaVerified` stops
  being permanently `false`). Must define a recovery path (recovery codes, or a CLI-only
  break-glass reset mirroring the existing `auth:set-password` pattern) before this ships — a
  two-founder system with no support desk cannot allow a lockout with no way back in.
- **Frontend:** enrollment flow (QR code + secret + confirmation code), a login-flow addition
  (TOTP prompt after password), and a management surface in the already-built Founder Settings
  page (view/regenerate/disable).
- **Complexity:** Medium — small in surface area, but security-sensitive and must not regress the
  existing refresh-token rotation/replay-defense flow.
- **Dependencies:** None functionally. Touches only the Auth Service, so it can run in parallel
  with Tags (disjoint code paths).
- **Risks:** Medium. The main risk is a founder locking themselves out; mitigated by the recovery
  path designed in from the start, not bolted on after. Recommend the founder explicitly review the
  recovery-path design before backend work starts, since getting locked out of the system holding
  the ledger has real operational cost.
- **Suggested order:** Second, in parallel with Tags.
- **Outcome:** Researched the existing auth system first (login flow, JWT lifecycle — `mfaVerified`
  had already been scaffolded into the access-token payload but was dead code, always `false`,
  never checked — refresh-token rotation/replay, `lib/mfa.ts`'s unwired otplib primitives) and
  reported three genuinely undefined security decisions before writing code, per instruction: the
  recovery mechanism, what re-authenticates an MFA-disable, and how the secret is stored at rest.
  Founder resolved all three plus a rollout policy: **(1) CLI-only break-glass reset** (new
  `npm run auth:reset-mfa`, mirroring `auth:set-password` exactly) — no recovery codes, no
  recovery-code storage or UI. **(2) Disabling MFA requires the current password AND a current TOTP
  code** — a valid session token alone is insufficient. **(3) The TOTP secret is application-level
  encrypted** (`lib/mfa-encryption.ts`, AES-256-GCM, random IV per call, `MFA_ENCRYPTION_KEY` env,
  its own key rather than reusing a JWT secret) — never plaintext, never hashed (a hash can't be
  reversed to check a live code). **(4) Rollout is opt-in**: a founder without MFA enrolled keeps
  logging in with password only; enrolling is what makes password + TOTP mandatory for that founder
  from then on — nobody is force-locked out by this shipping. **SEC-07** (new-device detection +
  notify-the-other-founder) stayed explicitly out of scope, per the founder's own item split.
  Shipped: 2 new `Founder` columns (`mfaSecretEncrypted`, `mfaEnabled`) + migration; login now
  returns a discriminated `mfaRequired` response — a short-lived provisional token
  (`mfaVerified: false`) when enrolled, refused by `authenticate` everywhere else, exchanged via a
  new `POST /auth/mfa/login-verify`; enroll/enroll-verify/disable endpoints; enrollment QR (new
  `qrcode` dependency, client-rendered from the returned `otpauth://` URI) and a management section
  in Founder Settings (status badge, enroll flow, password+code disable form). 12 new backend tests
  (encryption round-trip/tamper, full service-layer MFA behavior against in-memory fakes, a live-DB
  HTTP integration suite covering the entire enroll → gated-login → disable lifecycle including
  every rejection path) + 18 new frontend tests, 0 regressions (305 backend / 261 frontend total).
  Live-verified against the real backend: the login page correctly renders and surfaces the
  backend's own 401 for an unenrolled founder with no password set. Full interactive click-through
  of the enroll/TOTP/disable path was **not** live-browser-verified — per this project's own
  standing rule, this agent does not set a founder's real password (`auth:set-password` is
  founder-run only), and no founder currently has one set; the live-DB integration test exercises
  the identical real HTTP flow against the real database instead, temporarily on Mohiuddin's row
  (chosen specifically so it wouldn't race with `auth-flow.test.ts`'s use of Maruf's row), cleanly
  reset afterward.

### 3. Full Audit Trail hash-chain + Trace UI (Architecture §22, AT-02 / AT-05) — ✅ DONE (2026-07-20)

- **Backend:** replace/extend the current server-log-only `audit-log.ts` plugin with a persisted
  `audit_events` table (already named in the Dev Spec's schema list, never built), each row storing
  a hash of its own content plus the previous row's hash (tamper-evident chain); a query endpoint
  (none exists today — the current audit log is genuinely unqueryable via API); explicit,
  documented handling for "where the chain starts" (existing historical log entries are not
  retroactively chained — the chain begins at cutover, and that boundary is recorded, not hidden).
- **Frontend:** a "Trace" affordance on Journal entries and Timeline events (AT-05) linking to that
  entry's audit trail, plus a simple audit-log viewer page.
- **Complexity:** Medium-High. Retrofitting integrity infrastructure onto a system that already has
  live write paths (Journal posting, Money Accounts, Founder Settings reads) needs care: every
  existing mutation site needs to route through the new chained-hash write, and the hashing itself
  adds per-write overhead that needs to be measured, not assumed cheap.
- **Dependencies:** None blocking, but it only gains value from the day it's turned on — every
  write that happens before it exists is permanently outside the chain.
- **Risks:** Medium. Performance overhead on every mutation; a subtle chain-computation bug would
  silently defeat the entire point (tamper-evidence) without being obviously broken, so this needs
  its own dedicated verification suite, matching the Per-Trigger Test Suite Rule's spirit even
  though it isn't a DB trigger.
- **Suggested order:** Third — before Bank Reconciliation and Client/Vendor Due add many more
  write paths that would otherwise start life outside the chain.
- **Outcome:** Researched first, per instruction: confirmed no hash chain existed anywhere
  (`plugins/audit-log.ts` is process-log output only, unqueryable, unpersisted), that
  `journal_entries`/`journal_lines` immutability (Trigger 5) protects the ledger specifically and
  says nothing about behavioral events, and that Architecture §22 AT-03 + §31's own schema sketch
  both already specify `audit_events` as a NEW, SEPARATE table cross-referenced to the journal —
  not columns added to `journal_entries` itself, resolving the one place this item's plain-language
  framing ("every journal entry must participate in a hash chain") could have been read as
  conflicting with the locked Architecture. New `AuditEvent` model + migration
  (`20260720124815_audit_trail_hash_chain`, additive, hand-written rollback.sql, `verify:rollback`
  extended to all 5 migrations) + **Trigger 7** (unconditional UPDATE/DELETE rejection, same pattern
  as Trigger 5). Founder decisions: single global monotonic chain (not per-entity); financial writes
  independent of audit writes (a broken audit-chain write can never fail or roll back a
  ledger/business operation — enforced by wiring the chain as a best-effort event-bus subscriber,
  the exact "audit streams later" extension point `event-platform.ts` had already named); SHA-256
  via `node:crypto`; auth events (`auth.login.succeeded`/`.failed`, `auth.logout`) included, carrying
  only a founder id / attempted name, never a password or token.

  **A real design correction, caught while writing this module's own tests, not guessed or assumed:**
  because `sequence` is computed from the chain's own tip inside the same SERIALIZABLE transaction
  as the insert (never a native Postgres SEQUENCE — same reasoning already established for
  `ReferenceNumberCounter`), a dropped/failed best-effort write can never consume a sequence number;
  the next successful write just reuses it. This means a sequence gap is NOT the benign "missed
  write" the initial design comments assumed — under normal operation this table can never show one
  at all. A gap only ever means a row was deleted (most likely paired with re-chaining everything
  after it to also keep prevHash/hash checks clean, which is exactly why sequence continuity is
  checked as its own independent finding) or a numbering bug — both FAIL-level, same severity as a
  broken hash link. Corrected in all three places this reasoning appeared (schema.prisma,
  `audit-chain.subscriber.ts`, `verify-audit-trail.ts`) before this was reported as done, not left
  inconsistent. What best-effort delivery genuinely cannot detect — an action whose subscriber
  handler never ran at all (a crash between the financial commit and delivery) — leaves NO numeric
  trace either, so it's an honest, permanent blind spot of any best-effort log, not something either
  check claims to cover.

  Backend: `lib/audit-hash.ts` (canonical JSON via recursive key-sorting — deterministic regardless
  of JS object insertion order or Postgres JSONB's own internal reordering, proven by a round-trip
  test), `AuditEventRepository` + `AuditChainUnitOfWork` (mirrors `JournalUnitOfWork`'s shape
  exactly), `AuditTrailService` (hash-chain rule only — knows nothing about which domain events are
  audit-worthy), a new `events/audit-chain.subscriber.ts` (explicit allowlist of 14 event types,
  entity/founder extraction per type — deliberately excludes derived/byproduct events like
  `dashboard.changed`/`equity.changed`/`reference-number.assigned`), `GET /audit-events` (paginated,
  filterable) / `GET /audit-events/:id` / `GET /audit-events/trace/:entityType/:entityId`, and a new
  `verify:audit-trail` CLI (sequence continuity / prevHash linkage / hash integrity, each its own
  finding) wired into `audit:db`'s combined report too. Frontend: a `TraceDialog` component (AT-05's
  "three taps, always") wired onto both the Journal Detail page and the Timeline Detail dialog, plus
  a standalone `/audit-trail` page (the raw, technical log — every founder-facing screen elsewhere
  stays the plain-language view over the same data).

  36 new backend tests (hash determinism/tamper-sensitivity, the verification engine against
  constructed fixtures including a genuine deletion-forgery scenario, `AuditTrailServiceImpl`
  against in-memory fakes, the subscriber's allowlist/extraction logic, Trigger 7's own dedicated
  suite matching Trigger 5's precedent, and a live-DB HTTP integration test proving a real tag
  create→rename→archive lifecycle produces three self-consistent, correctly-ordered chained rows) +
  22 new frontend tests. 341 backend / 270 frontend total, 0 regressions. `verify:rollback` PASS
  across all 5 migrations; `verify:audit-trail` and `audit:db` both PASS against the real database
  (73 real rows accumulated from this session's own live testing — zero gaps, zero hash breaks).
  Verified live against the running dev server with a directly-minted token (`curl` against
  `GET /audit-events`) as an extra, test-framework-independent confirmation — full interactive
  click-through of the Trace UI in a browser was not possible for the same standing reason as the
  MFA round: this agent does not set a founder's real password, and neither founder has one set.

### 4. Bank Reconciliation Engine (Architecture §12) — ✅ DONE (2026-07-23, live-verified)

- **Backend:** four new tables (`statement_imports`, `statement_lines`, `reconciliation_matches`,
  `reconciliation_reports`) and migration; a statement parser (CSV at minimum; OFX/QIF optional,
  founder to confirm which formats their actual banks/MFS providers export); a matching algorithm
  (exact match by date+amount+reference first, fuzzy/tolerance match second, always leaving a
  manual-match path for anything the algorithm can't resolve confidently); reconciliation report
  generation (backend-computed, same "never derive in React" discipline as the existing Reports
  module).
- **Frontend:** statement import UI, a matching workspace (ledger lines vs. statement lines,
  side-by-side, click-to-match), a reconciliation report view, and the Reconciliation Status
  dashboard widget.
- **Complexity:** High — the single most complex remaining item. Matching-algorithm correctness is
  itself a financial-correctness concern, not just a UX concern: a wrong auto-match can hide a real
  discrepancy just as easily as a missed one.
- **Dependencies:** Money Accounts (done). Benefits from the Audit Trail (item 3) already existing,
  since every match/unmatch action is exactly the kind of event that trail exists to record.
- **Risks:** High. Recommend a dedicated worked-example test suite (mirroring how AR-09 rounding
  and the Two-Check Rule were each proven against an Architecture worked example) before this is
  considered done, not just unit tests of the matching function in isolation.
- **Suggested order:** Fourth — the largest single item, tackled once the smaller foundational
  pieces (Tags, MFA, Audit Trail) are out of the way.
- **Outcome:** Researched first, per instruction, before writing code — found two real planning
  gaps: BR-16 ("a month cannot lock until reconciled") governs a fiscal-period lock (BR-04) that
  has never been built, which itself depends on dual-founder confirmation (BR-07) that has also
  never been built. Reported this rather than silently building either as hidden scope; founder
  ruled BR-04/BR-07/BR-16 explicitly out of scope for this item (2026-07-21) — Reconciled status is
  tracked per account/period now, with nothing yet to gate against a lock that doesn't exist.
  Reported four genuine ambiguities in Architecture §12.2's matching table rather than guessing;
  founder resolved all four (2026-07-21): unresolvable multiple-candidate matches become
  AMBIGUOUS, never auto-chosen; "reference" means an external bank reference only, never N-FOS's
  own internal reference number, skipped entirely when absent; Wrong Amount corrections use the
  same reverse-and-repost mechanism as Wrong Date, never an in-place edit; the two duplicate
  shapes split into a reversal _candidate_ (two internal entries, one statement line — never
  auto-reversed) versus a statement anomaly (one internal entry, two statement lines — manual
  investigation only, no ledger action ever). Built: `StatementImport`/`StatementLine`/
  `ReconciliationMatch`/`ReconciliationReport` (purely additive, migration
  `20260721120000_bank_reconciliation_engine`), a CSV parser (new `papaparse` dependency; caught
  and fixed a real sign-convention bug in its own test suite — bank-statement Debit/Credit is the
  _opposite_ of N-FOS's own ledger convention), a pure, exhaustively-tested matching engine
  implementing every §12.2 row plus the four founder resolutions, and a Reconciliation Service that
  never writes to the ledger directly — every correction/classification/reversal calls the
  existing, unchanged Journal Posting Service / Transaction Engine, exactly as a founder's own
  manual Journal Workspace entry would. `BalanceEngine` gained an additive as-of-date balance query
  (reusing its existing aggregate primitive, never a second balance implementation) for the
  §12.2 "Balance mismatch" hard stop, which throws rather than completes on any nonzero
  difference. New `@fastify/multipart` wiring (previously installed but never registered) for the
  one file-upload endpoint. Full API + DTOs + SDK + a three-page frontend (import, matching
  workspace, report — render/export/print, Documents Vault storage deferred per founder decision).
  Reconciliation actions feed the existing Audit Trail chain via four new event types, zero new
  audit infrastructure. 45 new backend tests (matching engine every row + ambiguity resolutions,
  correction math, service orchestration rules against fakes) + 10 new frontend tests, 0
  regressions (194 backend / 280 frontend passing where DB-independent). **Genuinely incomplete:**
  Docker/Postgres was unreachable for the entire 2026-07-21 round (a documented, recurring
  environment limitation, not a code problem) — the migration was prepared (hand-verified against
  `prisma migrate diff --from-empty`'s own output, the same fallback already used once in Phase 1A)
  but not yet applied, and the matching engine/correction flow/balance hard stop had only been
  proven against fakes, never a real Postgres instance with real triggers. Founder accepted the
  implementation but explicitly withheld production approval pending live verification, and gave an
  8-step required sequence (migration apply, `verify:rollback`, `verify:audit-trail`, `audit:db`,
  full backend suite, full frontend suite, a real browser-equivalent walkthrough of the full
  import → match → resolve → complete → report → audit-trail → rollback → integrity lifecycle,
  confirm the dev database pristine) to be completed once Docker/Postgres returned, before this item
  could be marked complete.

  **2026-07-23 — Docker/Postgres confirmed reachable, full sequence completed.** Migration
  `20260721120000_bank_reconciliation_engine` applied cleanly (`prisma migrate deploy`).
  `verify:rollback` PASS across all 6 migrations. Since founder login is gated behind a real
  password this agent never sets (standing policy), the "real browser walkthrough" was driven
  end-to-end over direct HTTP against the running dev server using a hand-minted access token for a
  real founder row (same substitution precedent used for the MFA and Audit Trail rounds) — the full
  required lifecycle was exercised for real: statement import (CSV, 3 lines) → auto-match (produced
  exactly the expected MATCHED/WRONG_AMOUNT/UNKNOWN classification) → manual resolution
  (accept-correction on the wrong-amount match, classify on the unknown) → correction posting (a
  real reversal + replacement journal entry through the unchanged Journal Posting Service) →
  reconciliation complete → report generation → Audit Trail cross-check (`reconciliation.imported`,
  two `reconciliation.matchResolved`, `reconciliation.completed` all present and correctly attributed)
  → rollback verification → database integrity.

  This run **found and fixed one genuine service bug**, not a test-script error: `completeReconciliation`'s
  balance-mismatch check failed with a spurious 20.00 discrepancy. Root cause —
  `acceptCorrection`'s reversal entry and its replacement entry each post a brand-new journal line
  on the reconciled Money Account, but neither line was ever linked to a `ReconciliationMatch` row,
  so `fetchCandidateJournalLines`'s "still outstanding" query (`reconciliationMatches: { none: {...} }`)
  picked both up as unreconciled activity and corrupted `outstandingTotal`. Fixed in
  `reconciliation.service.ts` by having that query also exclude every journal entry reachable via a
  resolved match's `resultingJournalEntryId`, plus any entry that is a reversal of one of those —
  the "undo" half of a correction must never look like unreconciled activity. No schema change, no
  matching-rule change, no change to what a founder sees or does — this was a pure balance-check
  correctness fix, caught by the balance-mismatch hard stop doing exactly its job (blocking
  completion on a real discrepancy) rather than silently accepting wrong numbers, then traced to its
  root cause rather than worked around.

  Re-running the full backend suite as a regression check after the fix surfaced a second, unrelated
  issue: `FinancialCalculationServiceImpl`'s CF-02 test (`getRunway` "returns null when there is no
  expense history") assumed the whole dev database has zero historical `EXPENSE` entries — an
  assumption the live-flow run permanently invalidated, since Trigger 5 makes journal entries
  immutable (a reversal offsets the balance, it never erases the original entry). Confirmed this
  was an isolated assumption, not a broader pattern, by auditing every test in the same file plus
  the DTO-serialization test in `api-contracts/financial-calculation.test.ts` (the latter already
  used manufactured data, no live DB, no fix needed). Rescoped rather than weakened: the
  `getMoneySnapshot` test now asserts a before/after delta instead of an absolute total (still a
  real-Postgres integration test, just no longer assuming the DB starts empty); the `getRunway`
  "null when no expense history" test moved to hand-written fakes for `BalanceEngine`/
  `JournalLineRepository` — since `getRunway` deliberately aggregates business-wide with no
  date/account scope that could isolate it any other way — and a sibling non-null-branch case was
  added alongside it. Test cleanup (all three test journal entries reversed, the test Money Account
  archived) restored the ledger's net financial effect to zero; `verify:audit-trail` (112 rows,
  unbroken chain) and `audit:db` (9 passed, 1 pre-existing unrelated warning, 0 failed) both
  confirmed clean afterward. Final state: 377 backend / 280 frontend tests passing, 0 regressions,
  typecheck and lint clean.

### 5. Client Due (Architecture §14.1) — ✅ DONE (2026-07-23, live-verified)

- **Backend:** `clients` + `invoices` tables and migration; invoice creation posts Revenue through
  the _existing_ `recordIncome` path in the Transaction Engine, wrapped with due-tracking metadata
  — the same "thin Business-Layer wrapper, zero duplicated posting logic" pattern already
  established for Subscription/Vendor/Client Payment. Aging (30/60/90+) is computed live from
  invoice + payment data, never stored, matching the Architecture's "no stored balance columns"
  principle.
- **Frontend:** Client list/detail, Invoice creation/list, an aging view, and the Client Due
  dashboard widget.
- **Complexity:** High (first of the pair — establishes the pattern).
- **Dependencies:** None blocking; benefits from Tags (item 1) for client categorization/search.
- **Risks:** Medium. The explicit risk to guard against is duplicating financial logic — invoice
  posting must call into the existing Transaction Engine, never reimplement posting.
- **Suggested order:** Fifth.
- **Outcome:** Researched first, per instruction, before writing code — found the Development
  Specification's own §14.1 schema sketch (Engagements/Projects/Milestones/Rate Card Versions,
  RV-06 payment-behavior scoring, RV-07 revenue concentration, RV-04 retainer auto-drafting)
  substantially larger than this roadmap item's own one-line summary, and found a genuine
  ambiguity over whether invoices post to the ledger at invoice time or receipt time. Reported
  both rather than guessing; founder resolved everything explicitly (2026-07-23): minimal V1 scope
  is Clients/Invoices/Invoice Lines/Receipts only, everything else deferred; invoices are pure
  due-tracking metadata that never post to the ledger — a Receipt is the only place money moves,
  atomically with its journal entry; VAT is a flat 5% (BR-15), founder-exemptible with a mandatory
  reason; invoice numbering (BR-05) gets its own dedicated gap-free counter (Trigger 8, mirroring
  Trigger 6's exact shape). Built: `Client`/`Invoice`/`InvoiceLine`/`Receipt` (purely additive,
  migration `20260723020303_client_due_engine`), Trigger 8 (`INV-YYYY-NNNNNN` numbering, its own
  independent `invoice_number_counters` table), a `ClientDueService` whose `recordReceipt` is
  genuinely atomic — a new, narrowly-scoped `ReceiptUnitOfWork` (not a widened `JournalUnitOfWork`)
  wraps one database transaction around both
  `JournalPostingService.postWithinTransaction` (newly exposed on that service's public interface)
  and `ReceiptRepository.create`, so a receipt and its journal entry commit or roll back together,
  never as two separate calls — directly addressing the class of bug the Bank Reconciliation
  round's own `resultingJournalEntryId`-set-after-the-fact pattern could produce. Client Due/aging/
  overdue are computed live in TypeScript (`due-calculation.ts`, pure and independently tested),
  never a Postgres VIEW or a stored column, matching every other derived figure in this codebase.
  Full API + DTOs + SDK + a three-page frontend (Clients list, Client detail with invoice list,
  Invoice detail with receipt recording) + a Dashboard widget. 34 new backend tests (pure
  VAT/aging/due-status math, service-level validation guards against fakes, and two live-database
  tests proving the atomic receipt-plus-journal write) + 13 new frontend tests, on top of the
  382/280 baseline = 416 backend / 293 frontend passing, 0 regressions. Live-verified in a real
  authenticated browser session (same hand-minted-refresh-token substitution as the reconciliation
  round's hand-minted-access-token approach, since this agent never sets a founder's real
  password): created a client, created a VAT-applicable invoice (correct `INV-2026-000001` number,
  correct +15-day due date, correct flat-5% VAT), recorded a partial receipt and confirmed the
  posted journal entry split the payment proportionally across Money Account/Revenue/VAT Payable
  exactly as designed, watched status transition Unpaid → Partially Paid with the outstanding
  balance updating live, and confirmed the Dashboard's Client Due widget reflected the same figures.
  Found and fixed one real automation-only pitfall along the way (a React-controlled `<select>`
  needs its change event dispatched properly, not just its DOM value set) — not a bug in the
  shipped code. Test fixtures (client, invoice, receipt's journal entry, test Money Account)
  reversed/archived afterward; `verify:rollback` (7 migrations), `verify:audit-trail` (370 rows,
  unbroken), and `audit:db` (9 passed, 1 pre-existing unrelated warning, 0 failed) all confirmed
  clean.

### 6. Vendor Due (Architecture §14.2) — ✅ DONE (2026-07-23, live-verified)

- **Backend:** `vendors` + `bills` tables, mirroring Client Due almost exactly on the expense side
  (`recordExpense` wrapper + the same aging computation, ideally extracted into one shared
  Due-Tracking service both Client Due and Vendor Due call, rather than two parallel
  implementations).
- **Frontend:** mirrors Client Due's UI (Vendor list/detail, Bill creation/list, aging view, Vendor
  Due widget).
- **Complexity:** Medium — meaningfully cheaper than Client Due _if_ built immediately after it,
  since the Due-Tracking abstraction and UI patterns are already proven and reusable.
- **Dependencies:** Client Due (item 5) should land first so its aging/Due-tracking abstraction can
  be shared rather than re-invented.
- **Risks:** Medium, same duplication risk as Client Due — mitigated by sharing the extracted
  Due-Tracking service rather than writing a second implementation.
- **Suggested order:** Sixth, immediately after Client Due.
- **Outcome:** Researched first, per instruction, reviewing the existing Client Due implementation
  before writing any code — found Architecture §14.2 has no BR-10-equivalent fixed payment term for
  bills, no DU-03-equivalent overdue rule, and no VAT rule of any kind for vendor bills; the
  Development Specification's `bills` schema sketch has no `due_date` field at all. Reported all of
  it rather than guessing; founder resolved every open question explicitly (2026-07-23) — see
  DECISIONS.md (6 new entries): a Bill's due date is always founder-supplied, never a computed
  default term; only due calculation, aging calculation, the status badge, and the dashboard widget
  are genuinely shared with Client Due (repositories, CRUD services, and unit-of-work classes stay
  deliberately separate); a Bill carries both an internal Trigger-9 `BILL-YYYY-NNNNNN` number and a
  free-text vendor reference number; Bills remain metadata-only, a Payment is the only
  ledger-writing event, atomically with its journal entry; gateway-fee tracking stays deferred,
  matching Client Due's own precedent.

  The shared infrastructure was extracted and regression-tested BEFORE any Vendor Due code was
  written: `services/due-tracking/` (pure, domain-agnostic `computeDue`/`bucketForDate`/
  `buildAgingBuckets`), `dto/due-tracking.ts`, and a generic `components/due-tracking/`
  (`DueStatusBadge`/`DueWidget`) replacing the Client-Due-specific versions — full Client Due
  backend + frontend regression stayed green after every extraction step. Built:
  `Vendor`/`Bill`/`BillLine`/`Payment`/`BillNumberCounter` (purely additive, migration
  `20260723042248_vendor_due_engine`), Trigger 9 (`BILL-YYYY-NNNNNN` numbering, its own independent
  counter table, mirroring Trigger 8's exact shape), and a `VendorDueService` whose `recordPayment`
  is genuinely atomic — a new, narrowly-scoped `PaymentUnitOfWork` (deliberately separate from
  `ReceiptUnitOfWork`, per the founder's own "keep... UnitOfWork separate" instruction) wraps one
  transaction around `JournalPostingService.postWithinTransaction` and `PaymentRepository.create`.
  A Payment posts `Dr <category EXPENSE account> / Cr <Money Location GL account>` — exactly 2
  lines, never 3, since there is no VAT line to add; unlike a Receipt, a Payment is an outflow and
  can be genuinely rejected by Trigger 3 (the Two-Check Rule/BR-19) for insufficient funds — its own
  dedicated live-database test proves this. Full API + DTOs + SDK + a three-page frontend (Vendors
  list, Vendor detail with bill list, Bill detail with payment recording) + a Dashboard widget built
  on the now-generic `DueWidget`. 11 new shared-calculation tests + 5 new Trigger 9 tests + 17 new
  `VendorDueServiceImpl` tests + 3 new live-database atomicity tests (including the insufficient-
  funds rejection) on the backend, plus new frontend page/component tests, on top of the 416/293
  baseline = 452 backend / 314 frontend passing, 0 regressions. Live-verified in a real
  authenticated browser session (the same hand-minted-`RefreshToken` technique the Client Due round
  established): funded a Money Account, created a vendor and a bill (confirmed dual numbering —
  internal `BILL-2026-000001` alongside a founder-typed vendor reference — and Total == Subtotal,
  confirming no VAT split), recorded a partial payment and confirmed the posted journal entry was
  exactly 2 lines with no VAT line, watched status transition Unpaid → Partially Paid live, and
  confirmed the Dashboard showed the Client Due and Vendor Due widgets side by side with matching
  aging figures. No service bugs found this round. Test fixtures reversed/archived afterward;
  `verify:rollback` (8 migrations), `verify:audit-trail` (453 rows, unbroken), and `audit:db` (9
  passed, 1 pre-existing unrelated warning, 0 failed) all confirmed clean.

### 7. Company Asset Register (Architecture §13) — ✅ DONE (2026-07-27, live-verified)

- **Backend:** `asset_register` + `asset_depreciation_schedules` tables; category-driven
  classification (§13.2); optional simple depreciation (§13.4, explicitly scoped as optional and
  simple — safe to trim further if it threatens the timeline). Likely reuses the Transaction
  Engine's existing Asset Conversion posting workflow (already built and live since Phase 1A) —
  this item mainly adds the register/tracking layer on top of a posting path that already exists,
  which is why it is lower-complexity than Client/Vendor Due despite being named alongside them in
  the original Phase 2 scope.
- **Frontend:** Asset Register list/detail, searchable by tag (§13.5 — needs item 1), a
  depreciation schedule display if built, and the "Company Assets: ৳x" figure on the Money
  Snapshot widget.
- **Complexity:** Medium.
- **Dependencies:** Tags (item 1) for the spec'd tag-based search; the already-existing Asset
  Conversion posting workflow.
- **Risks:** Low-Medium. Depreciation math needs correctness care but can be descoped to "no
  depreciation, just a register" without violating the Architecture, since §13.4 marks it optional.
- **Suggested order:** Seventh — closes Tier 1 on a comparatively easier win after the two hardest
  items (Bank Reconciliation, Client/Vendor Due).
- **Outcome:** Researched first, per instruction, reviewing the Architecture, Development
  Specification, existing Asset-related accounts, Journal/Transaction Engine, Audit Trail, Event
  Platform, Tags infrastructure, Timeline, Dashboard, Report Service, and Documents Vault roadmap
  before writing any code — found Architecture §13 has only five rules (AS-01 through AS-05);
  `recordAssetConversion` already existed live since Phase 1A, hardcoded to post `Dr 1500 Fixed
Assets / Cr Money`, its own code comment anticipating exactly this Phase 2 wrapping; no
  scheduler/cron infrastructure exists anywhere for AS-04's "auto-post," and the Development
  Specification places depreciation in Phase 4, not Phase 2; no Gain/Loss-on-disposal account
  existed; `EntityTagPicker` was fully built and generic since the Tags round but had never been
  consumed by a real page; Documents Vault doesn't exist and depends on Asset Register, not the
  reverse; the Dashboard's "Company Assets" figure was already live via
  `FinancialCalculationService.getMoneySnapshot`, needing zero new backend work. Reported all of it
  rather than guessing; founder resolved seven open questions explicitly (2026-07-27) — see
  DECISIONS.md (6 new entries): V1 scope is Register/Acquisition/Disposal/Status/Classification/
  Tags/Search only, depreciation entirely deferred (no schedules, scheduler, auto-posting,
  accumulated depreciation); Asset Register becomes the sole, canonical posting path — the
  standalone Asset Conversion workflow is fully removed, not hidden, so ledger and register cannot
  diverge; disposal is a tracked, once-only accounting event with its own
  `disposalJournalEntryId`; Gain and Loss on Disposal get separate accounts, never a netting
  account; category (Equipment/Furniture/Electronics/Vehicle/Other) is metadata only, every asset
  still posts to `1500 Fixed Assets`; Documents Vault stays deferred, no file uploads.

  Built `Asset` (purely additive except one enum extension — migration
  `20260727174242_asset_register`): `AssetCategory`/`AssetStatus` enums, plus `ASSET_DISPOSAL`
  added to the existing `JournalEntryType` enum — the first migration in this project to extend a
  live enum rather than create a new one, whose hand-written rollback does the standard Postgres
  rename-recreate-swap dance (see DECISIONS.md, a new precedent). Two new Chart of Accounts
  entries, `6800 Loss on Asset Disposal` (EXPENSE) and `7100 Gain on Asset Disposal` (OTHER) —
  typed opposite each other to satisfy `BalanceEngine.isDebitNormal`'s ASSET/EXPENSE-only
  debit-normal rule — bringing the shared+per-founder total to 35 accounts.
  `repositories/asset-repository/` (tag-filtered `findMany` via the same two-step `EntityTag`
  lookup every tag-filterable repository needs) and a new `repositories/asset-unit-of-work/`
  serving both atomic operations this round needs (acquire and dispose) — still its own dedicated
  file, per the founder's standing "keep UnitOfWork separate" instruction. `AssetRegisterService`:
  `acquireAsset` atomically posts a 2-line `ASSET_CONVERSION` entry and creates the Asset row;
  `disposeAsset` computes `gainLoss = proceeds − cost` (valid since NBV always equals cost with
  depreciation deferred) and posts a 2- or 3-line `ASSET_DISPOSAL` entry, omitting the gain/loss
  line on an exact break-even and the money line entirely when proceeds are zero — no zero-amount
  journal line is ever written — and rejects a second disposal outright. The old standalone
  `recordAssetConversion` (Transaction Engine method, `POST /journal/asset-conversion` route,
  frontend picker form) was deleted across ~12 backend/frontend files. Full API + DTOs + SDK. New
  `asset.created`/`asset.updated`/`asset.archived`/`asset.disposed` events plus a republished
  `journal.posted` feed the existing Audit Trail chain, zero new infrastructure. Frontend: Assets
  list (category/status/tag filters, search, Acquire Asset dialog), Asset detail (cost, category,
  status select restricted to IN_USE/IDLE, Dispose/Archive, `EntityTagPicker`'s first real
  production usage, Ledger links to both the acquisition and disposal entries), nav entry — no new
  Dashboard widget needed since the Money Snapshot's existing figure already reflects every
  acquisition/disposal live.

  15 new `AssetRegisterServiceImpl` tests + 5 new live-database atomicity tests (including a real
  ৳5,000.00 gain disposal and double-dispose rejection) on top of the 452/314 baseline = 469
  backend / 322 frontend passing, 0 regressions. Two pre-existing test fragilities surfaced by this
  round's own additions: `api-integration.test.ts`'s hardcoded account count updated to 35, and —
  found only after this round's own live verification funded a test Money Account — five more
  absolute-founder-capital-balance assertions broke the same way `report.service.test.ts` did
  during Vendor Due; rather than patch five more files, this round's own funding Capital
  Contribution was reversed instead, restoring the shared dev database's baseline exactly (the
  simpler, more targeted fix), and `asset-register.atomicity.test.ts`'s own equivalent absolute
  assertion was rewritten to a before/after delta.

  **Live-verified 2026-07-27** in a real authenticated browser session (the same hand-minted
  `RefreshToken` technique, never a password): confirmed the old Asset Conversion picker entry is
  gone from the Journal Workspace; acquired an asset ("Standing Desk," Furniture, ৳3,000.00) and
  confirmed the posted `ASSET_CONVERSION` entry was exactly 2 lines; confirmed the Dashboard's
  Company Assets figure and Timeline entry updated with zero new backend code; confirmed
  `EntityTagPicker` renders on the asset detail page as its first real consumer; disposed the asset
  at a gain (proceeds ৳3,500.00) and confirmed the posted `ASSET_DISPOSAL` entry was exactly 3
  lines (`Dr Bank ৳3,500.00 / Cr Fixed Assets ৳3,000.00 / Cr Gain on Asset Disposal ৳500.00`);
  confirmed the Dashboard correctly returned Company Assets to ৳0.00 and increased net worth by
  exactly the ৳500.00 gain; confirmed double-dispose rejection at both the UI level (Dispose button
  gone) and the service level (a direct second API call returned `400 VALIDATION_ERROR: "This
asset has already been disposed"`); attached a tag via `EntityTagPicker` and confirmed the Assets
  list's tag filter correctly returned the asset for its own tag and correctly returned empty for
  an unrelated tag. No service bugs found this round. Test fixtures (3 journal entries including
  the funding Capital Contribution, 1 asset, 1 Money Account) reversed/archived afterward;
  `verify:rollback` (9 migrations), `verify:audit-trail` (622 rows, unbroken), and `audit:db` (9
  passed, 1 pre-existing unrelated warning, 0 failed) all confirmed clean.

---

## Tier 2 — Important

Rounds out the financial picture (P&L, Tax, Budgets) and closes real operational risk (Backup)
without which the system works but is thinner or less safe than it should be.

### 8. Profit & Loss Report (Architecture §26) — ✅ DONE (2026-07-30, live-verified)

- **Backend:** one new Report Service method — Revenue accounts minus Expense accounts over a
  period — following the exact pattern already proven by Trial Balance and the Founder Equity
  Statement. No new tables.
- **Frontend:** one new report page, reusing the Reports module's existing CSV export and print
  scaffolding.
- **Complexity:** Low. This is a genuine quick win and does not need to wait for anything else in
  this roadmap — flagged for pulling forward.
- **Dependencies:** None.
- **Risks:** Low.
- **Suggested order:** Eighth by strict tier grouping, but the founder may reasonably choose to
  pull this earlier — it could run in parallel with almost anything in Tier 1 with no conflict,
  since it touches only the read-only Report Service.
- **Outcome:** Researched first, per instruction, reviewing Architecture §26, the existing Trial
  Balance implementation, Financial Calculation Service, Balance Engine, Journal Engine, Timeline,
  Dashboard, Report Service, and the existing CSV/Print infrastructure before writing any code —
  found Architecture §26 itself has no worked example or rule numbers (unlike most other sections),
  every existing balance method (`getAccountBalance`, `getMoneyAccountBalanceAsOf`) computes
  since-inception or as-of-a-point, never a bounded PERIOD movement, so a P&L's core arithmetic was
  genuinely new; and — the highest-leverage finding — the Profit/Loss Allocation sweep (§7.3) that
  Architecture describes as "real-time, continuous... on every revenue/expense posting" has **no
  caller anywhere in the live system**: `EquityEngine.allocateProfitOrLoss` is fully built and
  unit-tested but is dead code, never invoked by `recordExpense`/`recordIncome` or any event
  subscriber. Reported all of it rather than guessing; founder resolved six open questions
  explicitly (2026-07-27): the report must be computed directly from Revenue/Expense/Other account
  movements, never from Profit Share balances, `3900 P&L Summary (Clearing)`, or the sweep — kept
  completely independent of that (still-deferred) mechanism; the structure is Revenue / Expenses /
  Operating Profit / Other Income / Other Expense / Net Profit, with `3900` unconditionally
  excluded from every section; "P&L by Client" is deferred, V1 covers overall P&L plus GL-account
  ("service line") classification only; the default period is the current calendar month, with any
  custom period selectable; Trend charts and YoY comparison are deferred, no charting library is
  introduced, V1 ships single-period report + CSV export + Print only; a Dashboard widget reusing
  the exact same calculation as the report (never a duplicate implementation) shows This Month
  Revenue/Expenses/Net Profit.

  Built: `BalanceEngine.getAccountMovementForPeriod` (new — the same debit/credit-normal sign
  convention as `getAccountBalance`, scoped by an `entryDate` range instead of since-inception, on
  top of the existing `aggregateDebitCredit` primitive — zero repository changes needed).
  `ReportServiceImpl.getProfitAndLoss(startDate, endDate)`: validates `startDate <= endDate`,
  classifies every non-zero REVENUE/EXPENSE/OTHER account's period movement (mirroring
  `getTrialBalance`'s own per-account, non-zero-only, `Promise.all`-batched pattern), and buckets
  OTHER accounts into Other Income vs. Other Expense by their own sign FOR THAT PERIOD — the same
  "abnormal but valid position" convention `getTrialBalance` already uses, applied per-period
  instead of since-inception, so a future OTHER account is classified correctly with zero code
  changes and no hardcoded income-vs-expense list. `3900` is filtered out by account code before
  any classification runs. Full API (`GET /reports/profit-and-loss?startDate=&endDate=`) + DTOs +
  SDK. Frontend: `/reports/profit-and-loss` (required start/end date inputs defaulting to the
  current calendar month via a new shared `lib/current-month.ts`, four line-item sections plus
  Operating Profit/Net Profit summary rows, Export CSV and Print reusing the existing
  `lib/csv-export.ts`/`window.print()` infrastructure verbatim, a `ReportCard` entry on `/reports`)
  and a Dashboard "This Month" widget that calls the identical `useProfitAndLoss` hook/endpoint
  with `lib/current-month.ts`'s computed range — no second calculation, no new backend route for
  the widget.

  20 new backend tests (`getAccountMovementForPeriod` date-window isolation, `getProfitAndLoss`
  classification/exclusion/bucketing/validation, one new `api-integration.test.ts` self-consistency
  case) + 12 new frontend tests (report page defaults/sections/export/print, Dashboard widget,
  Dashboard page wiring), on top of the 469/322 baseline = 474 backend / 331 frontend passing, 0
  regressions. Typecheck/lint clean across apps/api + apps/web + packages/shared.

  **Live-verified 2026-07-30** in a real authenticated browser session (the same hand-minted
  `RefreshToken` technique, never a password): funded a test Money Account, posted a real Income
  (Consulting Revenue, ৳2,000.00) and Expense (Facilities, ৳800.00), and confirmed the report showed
  exactly `Revenue ৳2,000.00 / Expenses ৳800.00 / Operating Profit ৳1,200.00 / Net Profit
৳1,200.00`; confirmed the Dashboard's "This Month" widget showed the identical three figures,
  proving the shared-calculation requirement; confirmed switching to a custom date range (June,
  with no activity) correctly refetched and showed all-empty sections; confirmed Export CSV
  triggered a correctly-named download and Print called `window.print()`. No service bugs found
  this round. Test fixtures (3 journal entries, 1 Money Account) reversed/archived afterward;
  `verify:rollback` (9 migrations — no new migration this round, a pure read-side addition),
  `verify:audit-trail` (666 rows, unbroken), and `audit:db` (9 passed, 1 pre-existing unrelated
  warning, 0 failed) all confirmed clean.

### 9. Subscriptions & Renewals Register (Architecture §15) — ✅ DONE (2026-07-31, live-verified)

- **Backend:** `recurring_items` table, renewal-date tracking, "due soon" query. Reuses the
  existing Subscription Payment wrapper for the actual posting — this item only adds the register
  and renewal-date awareness on top.
- **Frontend:** Subscriptions list/detail, the Renewals Due dashboard widget.
- **Complexity:** Medium.
- **Dependencies:** None blocking.
- **Risks:** Low.
- **Suggested order:** Ninth.
- **Outcome:** Researched first, per instruction, reviewing Architecture §15, the Development
  Specification, Client Due, Vendor Due, Asset Register, Journal Engine, Balance Engine, Event
  Platform, Audit Trail, Dashboard, Timeline, Report Service, and the Policies table before writing
  any code — found no scheduler/cron infrastructure exists anywhere in this codebase (only a code
  comment in `event-platform.ts` naming "email, push, webhooks" as hypothetical future subscribers),
  so a real notification was never possible in V1 regardless of scope; found `recordSubscriptionPayment`
  already existed live, a free-text Transaction Engine wrapper defaulting to `6200 Tooling &
Subscriptions` and delegating to `recordExpense`, structurally identical to how `recordAssetConversion`
  predated Asset Register; and found `Policy` (key/value store, live since Phase 1B) had never been
  read by any Service Layer consumer. Reported all of it; founder resolved seven open questions
  explicitly (2026-07-30) — see DECISIONS.md: Vendor is optional (`vendorId` nullable); the reminder
  is V1 in-app only (Dashboard widget + Subscription Register highlighting), no email/push/SMS;
  the reminder window is a new Policy key, `subscription_reminder_window_days`, default 14; the
  Subscription Register becomes the sole canonical renewal workflow — the old free-text Subscription
  Payment Journal Workspace flow is fully removed, not hidden, mirroring Asset Register's own removal
  precedent; cycles are a fixed enum (Monthly/Quarterly/Yearly); no status enum — archive uses
  `archivedAt`, "Lapsed" is computed live from `nextRenewalDate` at runtime, never stored; every
  renewal creates a history record linked to its journal entry.

  Built: `RecurringCycle` enum + `RecurringItem` + `RecurringItemRenewal` (purely additive
  migration, no ledger-table contact), `subscription_reminder_window_days: 14` seeded as this
  codebase's `PolicyRepository`'s first real Service Layer consumer. `SubscriptionServiceImpl`:
  `createSubscription`/`updateSubscription`/`archiveSubscription` are metadata-only, no ledger
  write; `markRenewed` is genuinely atomic with its journal entry via a new, narrowly-scoped
  `SubscriptionUnitOfWork` wrapping ONE transaction around three writes — the journal post, the
  renewal-history row, and the subscription's own `nextRenewalDate` advancement (write-ordered so
  the history row is created before the date advances, making "no history row" alone sufficient
  proof a failed write never partially applied). A renewal posts the same 2-line `Dr category / Cr
money` `EXPENSE` shape every other simple expense posting in this codebase uses. `addCycle(date,
cycle)` is a pure, independently unit-tested date-math function that advances 1/3/12 months and
  clamps to the target month's own last day (Jan 31 + 1 month = Feb 28, never Mar 3); the next
  renewal date is always computed from the subscription's own prior `nextRenewalDate`, never from
  "today," so a late renewal never drags the anniversary forward. The old free-text Subscription
  Payment workflow (service method, schema, route, frontend SDK/hook/form/test, and the
  `'subscription-payment'` `POSTABLE_ENTRY_TYPES` entry) was removed outright across 12 files.

  **Bug found and fixed this round:** `markRenewed`'s BR-19 (Two-Check Rule) rejections were
  reaching the HTTP layer as a generic 500 `INTERNAL_ERROR` instead of the correct 422
  `INTEGRITY_RULE_VIOLATION` — traced to `JournalPostingService.postWithinTransaction()`
  deliberately never mapping raw database errors (only its own `post()`/`reverse()` wrap that with
  `rethrowKnownOrMapDatabaseError`), so any service composing its own unit-of-work around
  `postWithinTransaction` directly must do that mapping itself. `SubscriptionServiceImpl.markRenewed`
  now does. The identical, pre-existing gap was found in `VendorDueServiceImpl.recordPayment` (masked
  there by an atomicity test that only pattern-matched the raw error message, never asserted the
  HTTP status) and is very likely present in Client Due and Asset Register's equivalent atomic
  writes too — flagged as a separate follow-up task rather than expanding this round's scope, since
  those are already-shipped modules outside Subscriptions' own roadmap item.

  Full API (`POST/GET/PATCH /subscriptions`, `POST /subscriptions/:id/archive`,
  `POST /subscriptions/:id/renew`) + DTOs + SDK. Frontend: `/subscriptions` (list, vendor filter,
  live "Due Soon"/"Lapsed" badges computed from `nextRenewalDate` + the reminder window the list
  endpoint bundles alongside it) and `/subscriptions/:id` (registered amount, Mark as Renewed,
  Archive, full renewal history with links to each journal entry) plus a Dashboard "Renewals Due"
  widget (a short preview of due-soon/lapsed subscriptions, same shape as Recent Activity's own
  "preview + view-all link" pattern) — no second calculation anywhere, all three surfaces derive
  "due soon"/"lapsed" from the identical pure function.

  27 new backend tests (cycle-math isolation, `SubscriptionServiceImpl` orchestration, live-database
  atomicity including a BR-19 rejection and repeated cumulative renewals, one new
  `api-integration.test.ts` end-to-end BR-19-to-422 case) + 24 new frontend tests (list/detail page
  lifecycle, Mark as Renewed, archive, the renewal-status pure function, the Dashboard widget), net
  of removing the old Subscription Payment workflow's own tests = 497 backend / 354 frontend
  passing (474/331 baseline), 0 regressions. Typecheck/lint clean across apps/api + apps/web +
  packages/shared.

  **Live-verified 2026-07-31** in a real authenticated browser session (the same hand-minted
  `RefreshToken` technique, never a password): confirmed the old "Subscription Payment" entry is
  genuinely gone from the New Entry picker (8 remaining types, not 9); registered a subscription
  (GitHub, Monthly, ৳500.00, next renewal 5 days out) and confirmed it showed "Due Soon" immediately;
  funded a fresh test Money Account via a real Capital Investment; Marked it as Renewed overriding
  the Money Location to the funded account, and confirmed the posted journal entry's exact 2-line
  `EXPENSE` shape (`Dr Tooling & Subscriptions / Cr Bank Account(s)`), the renewal history row
  (correct period = the OLD `nextRenewalDate`), `nextRenewalDate` advancing exactly one month
  (8/5/2026 → 9/5/2026), and the Dashboard's Money Snapshot/This-Month-P&L/Renewals-Due widget all
  updating consistently (the renewed subscription correctly dropped out of "due soon" once its new
  date moved outside the 14-day window); confirmed Archive removed the renew/archive actions and
  showed the Archived badge while preserving renewal history. `verify:rollback` (10 migrations),
  `verify:ledger`, and `verify:audit-trail` (779 rows, unbroken) all confirmed clean; test fixtures
  (1 subscription, its 1 renewal, 1 Money Account, 1 Capital Investment) left in the shared dev
  database in their natural end state (archived), matching this round's own established precedent
  of not scrubbing verification data that a future round can equally reuse.

### 10. Budgets (Architecture §16) — ✅ DONE (2026-08-10)

**Status as of 2026-08-10: built and live-verified in a real authenticated browser session.**
Research report (5-point: what's required, what's reusable, minimum changes, ambiguities, deferrals)
→ founder locked all three flagged ambiguities using this agent's own recommendations → implementation
plan briefly confirmed ("No new ambiguity — proceeding") → built exactly the locked scope, no
expansion. 542 backend / 367 frontend tests passing, 0 regressions; `verify:rollback` PASS (12
migrations); `verify:audit-trail` PASS (1,178 rows, unbroken); `audit:db` PASS (9 passed, 1
pre-existing unrelated warning, 0 failed). No bugs found during live verification — see
DECISIONS.md for the locked-decision writeups and CHANGELOG.md for the complete outcome.

**Locked scope — build now:** One `Budget` row per EXPENSE category per calendar month (no
recurring budgets, no auto-copy-forward, no templates); a single `/budgets` page combining the
Register and Budget-vs-Actual views (no separate report page); `used`/`remaining`/`usedPercentage`/
`status` computed live via `BalanceEngine.getAccountMovementForPeriod`, never stored; fixed 90%
(WARNING) / 100%+ (EXCEEDED) thresholds, never configurable, never blocking a posting (EX-07).

**Explicitly deferred:** A Dashboard Budget widget, AI Insights integration, recurring/auto-copy
budgets, budget templates, configurable thresholds, any notification/scheduler/background worker,
and a new reusable Design System progress-bar component.

**Backend:** `budgets` table (purely additive migration, one new table); budget-vs-actual is a
read-only aggregation over existing Chart of Accounts categories and Journal data via the existing
`BalanceEngine.getAccountMovementForPeriod` — no new posting workflow, no new mutation risk, no new
balance primitive.

- **Frontend:** Budget creation/edit/archive on one combined `/budgets` register-and-vs-actual page.
- **Complexity:** Medium.
- **Dependencies:** Chart of Accounts (done).
- **Risks:** Low — pure aggregation, not a new financial-mutation surface.
- **Suggested order:** Tenth. Its category-based aggregation pattern is directly reusable by Goals
  and Financial Health Score later, so building it before those two is not just tier-ordering, it's
  a real dependency for doing them well.

### 11. Tax / VAT Tracking (Architecture, M14, simple domestic) — ✅ DONE (2026-08-10, VAT Summary report only)

**Status as of 2026-08-10: the VAT Summary report is built and live-verified; Corporate Tax
Provision remains explicitly deferred, gated on the same founder/accountant confirmation this
item's own risk note already called for.** Research report (10-point: what's required, which
transactions are taxable, calculation/representation, inclusive-vs-added-on-top, scope, ledger/
report impact, invoice display, Bangladesh-specific-rules-defined-or-not, reuse, minimum changes) →
founder locked the narrowest of the options presented → built exactly that scope, no expansion. 544
backend / 372 frontend tests passing, 0 regressions; no migration needed (`2300 VAT Payable` already
existed); `verify:audit-trail` PASS (1,234 rows, unbroken); `audit:db` PASS (9 passed, 1
pre-existing unrelated warning, 0 failed). No bugs found in the new feature itself during live
verification (one pre-existing, unrelated test-fixture gap from the Budgets round was found and
fixed during this round's own regression typecheck — see DECISIONS.md). See DECISIONS.md for the
locked-decision writeups and CHANGELOG.md for the complete outcome.

**Locked scope — build now:** One read-only VAT Summary report (`/reports/vat-summary`) showing a
chosen date range, VAT collected in that period, and the current `2300 VAT Payable` balance —
reusing `BalanceEngine.getAccountMovementForPeriod`/`getAccountBalance` exactly as the P&L Report
and Trial Balance already do. The existing flat-5%-with-exemption VAT rule on Client Invoices
(2026-07-23) is unchanged and was not touched.

**Explicitly deferred:** Corporate Tax Provision (the `2400 Corporate Tax Provision` account stays
seeded but unused — no rate, timing, formula, or automation invented); any VAT scope expansion
beyond Client Invoices (Vendor Bills, Office Expenses, Assets, Subscriptions all remain untaxed, by
the same 2026-07-23 decision); a configurable/multi-rate tax engine; a VAT remittance/payment
workflow; NBR-filing-ready export packages; any tax automation, scheduler, or notification.

- **Backend:** `ReportServiceImpl.getVatSummary` — no new table, no new posting logic, pure
  aggregation over an account that already exists and already receives real postings.
- **Frontend:** VAT Summary report page only — no tax-provision tracker report (deferred with the
  tracker itself).
- **Complexity:** Low, as actually scoped (the roadmap's original "Medium" estimate assumed the
  now-deferred tax-provision tracker too).
- **Dependencies:** Client Due (item 5, done) — VAT already attaches to Invoices, not raw ledger
  postings.
- **Risks:** Low for what was built (pure read-only aggregation, matching Budgets' own risk profile).
  The Corporate Tax Provision tracker's risk note stands unchanged and unresolved: **explicit
  founder/accountant confirmation of the actual computation rules is still required before any of
  that work starts.**
- **Suggested order:** Eleventh, after Client/Vendor Due — completed in that position.

### 12. Client Management & Business Operations (founder decision 2026-07-31, not in the original Architecture §14.1-scoped Client Due) — ✅ DONE (2026-08-09)

**Status as of 2026-08-09: built and live-verified in a real authenticated browser session, same
session as the decision-lock round.** Research report → founder decisions locked → implementation
plan → founder go-ahead ("Proceed with the approved implementation plan... Follow the project's
standard workflow: research/confirm → implement → test → live verify → cleanup → governance sync →
commit") → built exactly the locked scope below, no expansion. 524 backend / 361 frontend tests
passing, 0 regressions; `verify:rollback` PASS (11 migrations); `verify:audit-trail` PASS (1,067
rows, unbroken); `audit:db` PASS (9 passed, 1 pre-existing unrelated warning, 0 failed). Two real
bugs found and fixed during live verification (Client Activity ordering used the wrong timestamp
field; Client Activity summaries double-prefixed their own label) — see DECISIONS.md for both
writeups. Also found and fixed, unrelated to this feature: a stray unreversed Capital Contribution
from the Subscriptions round (2026-07-31) was inflating the shared dev database's baseline,
breaking 9 pre-existing tests across 7 files — reversed via the real `JournalPostingService`,
restoring the documented pristine baseline (see DECISIONS.md and CHANGELOG.md for the full trace).
See CHANGELOG.md for the complete outcome writeup.

**Locked scope — build now:** Client profile expansion (companyName/phone/email/address/logo/
notes), a new `Deal` entity (`One Client → Many Deals → Many Invoices`, `Invoice` belongs to exactly
one `Deal`), Receipt extended with `method`/`note` + a computed payment-percentage display, a
Client outstanding-balance summary aggregated across a client's invoices, a Client Activity/History
view scoped to the Client profile (event-catalog-driven, not a second Timeline), Client search
(id/name/companyName/phone/email), a simple Office Expense Register (no attachments), one reusable
branding/logo component applied across Login/App Shell/Dashboard/Reports/Client pages/Invoice print
view, and a professional print-ready Invoice layout (browser print only).

**Explicitly deferred, remaining separate future roadmap items:** Documents/attachments of any kind
(owned entirely by Documents Vault, item 13 below); actual downloadable PDF generation (uses the
existing `window.print()` infrastructure for now; a real PDF library is chosen once, by the
Export/Accountant Pack item, item 15, not twice); Excel/`.xlsx` generation (existing CSV export
continues; `.xlsx` infrastructure is Export/Accountant Pack's to own); reminders/notifications
beyond the existing passive-highlight pattern; any workflow/approval system, background worker, AI
feature, or general-purpose/enterprise CRM functionality.

**Implementation plan:**

- **Models (new):**
  - `Deal` — `id`, `clientId` (FK → `Client`), `title`, `description?`, `totalValue` (Decimal),
    `startDate`, `expectedDeliveryDate?`, `paymentTerms?`, `deliverables` (structured, e.g. a
    `DealDeliverable[]` child table — description/qty/unit price — mirroring `InvoiceLine`'s
    existing shape rather than a free-text blob, so a Deal's deliverables can seed an Invoice's
    lines directly), `includedFeatures?` (text/array), `notes?`, `status` (enum: `DRAFT`/`ACTIVE`/
    `COMPLETED`/`CANCELLED`), `archivedAt`, `createdAt`. One repository
    (`DealRepository`), one service (`DealService`) — own CRUD, no shared UnitOfWork needed since a
    Deal creation itself never posts a journal entry (only its Invoices' Receipts do).
  - `Invoice` — add `dealId String @map("deal_id") @db.Uuid` + relation, `@@index([dealId])`. Every
    existing Invoice field/behavior (numbering, VAT, `dueDate` = issueDate+15d, Receipt-based
    partial payment) is unchanged; this is an additive foreign key, not a rewrite. Existing
    Invoices predate Deal — a backfill/migration strategy for pre-existing rows (nullable `dealId`
    vs. a required backfill) is a concrete open question for the migration-review step, not decided
    here.
  - `InvoiceLine` — add optional `quantity Decimal?` and `unitPrice Decimal?` (currently only
    `description`+`amount` exist); when both are present, `amount` must equal `quantity *
unitPrice` (service-layer validation, not a DB CHECK constraint, matching this project's
    existing convention for cross-field rules like VAT-exempt-reason).
  - `Receipt` — add `method String?` and `note String?`. No other field changes; the existing
    atomic Receipt+JournalEntry creation, the overpayment guard, and `computeInvoiceDue()` all stay
    exactly as they are.
  - `Client` — add `companyName?`, `phone?`, `email?`, `address?`, `logoUrl?` (or a Documents-Vault-
    style reference once that exists — for now a plain nullable string, since no file storage
    exists yet per the deferral above), `notes?`. `contactInfo` stays (existing data, not migrated
    away) unless the founder wants it folded into the new fields — flagged as a small open question
    for the actual migration-review step.
  - `OfficeExpense` — `id`, `date`, `category` (free-text or a small fixed enum — precedent both
    ways exists in this codebase: `Asset.category` is free-text metadata, `RecurringCycle` is a
    fixed enum; recommend free-text to avoid a migration every time a new category is needed, same
    reasoning as Tag's free-form `entityType`), `description`, `amount`, `moneyAccountId` (FK),
    `responsiblePerson` (free-text, no separate Person/Employee entity exists in this codebase to
    reference), `note?`, `journalEntryId` (unique, mandatory — same atomic-creation discipline as
    every other registered-entity module), `createdByFounderId`, `createdAt`. A dedicated
    `OfficeExpenseUnitOfWork` (mirroring `AssetUnitOfWork`/`SubscriptionUnitOfWork`) composes the
    row-create with `JournalPostingService.postWithinTransaction`'s `recordExpense` path in one
    transaction — and must call `rethrowKnownOrMapDatabaseError` itself (the gap already found and
    documented in Subscriptions/Vendor Due, DECISIONS.md 2026-07-31 entry) so a BR-19 rejection
    surfaces as 422, not 500.
  - Event catalog (`apps/api/src/events/catalog.ts`) — add `deal.created`/`deal.updated`/
    `deal.completed`/`deal.archived`/`client.noteAdded`/`officeExpense.created` alongside the
    existing `client.*`/`invoice.*` events, for the Client Activity/History view to consume (see
    below). No changes to `JournalEntryType` or the global Timeline's own data source.

- **API changes:**
  - `Deal`: `GET/POST /clients/:clientId/deals`, `GET/PATCH /deals/:id`, `POST /deals/:id/archive` —
    same shape as every existing sub-resource route (Money Account, Asset, Subscription).
  - `Invoice`: existing create route gains a required `dealId`; existing read/list routes
    unchanged.
  - `Receipt`: existing record-receipt route gains optional `method`/`note` fields.
  - `Client`: existing update route gains the new profile fields; a new `GET /clients/search?q=`
    endpoint (id/name/companyName/phone/email, case-insensitive `contains`/prefix match — no full-
    text-search infrastructure introduced, matching the "not a universal search engine" scope
    decision).
  - `OfficeExpense`: `GET/POST /office-expenses`, `GET /office-expenses/:id`, `POST
/office-expenses/:id/archive` (soft-delete, DL-01 convention).
  - Client Activity/History: `GET /clients/:clientId/activity` — reads from the event catalog's
    stored/published events for that client (exact persistence mechanism — whether recent events
    need their own queryable store, since the in-memory event bus is not itself a query source — is
    a concrete open question for the actual build, not resolved here).
  - All new/changed DTOs go through the existing `api-contracts/` mapper pattern (fixed 2dp money
    strings, no raw Prisma types crossing the API boundary).

- **Services:** `DealService` (new, CRUD only), `OfficeExpenseServiceImpl` (new, one atomic
  `recordExpense` method via `OfficeExpenseUnitOfWork`), `ClientDueServiceImpl` extended (search,
  activity feed, outstanding-summary aggregation), `ClientRepository`/`InvoiceRepository`/
  `ReceiptRepository` extended for the new fields — no existing service's core logic (VAT, due-date
  computation, overpayment guard) changes.

- **Frontend pages:** expanded `client-detail-page.tsx` (profile fields, Deals list, aggregated
  outstanding, Tags via `EntityTagPicker`, Activity/History panel, Documents "coming later"
  placeholder); new Deal list/detail pages (or a Deals tab within the Client page — a concrete UX
  call for the actual build, not decided here, governed by the "no excessive tabs" UI rule above);
  `invoice-detail-page.tsx` gains a Print button (`window.print()` + a new print-only layout:
  branding component, company/client/deal info, itemized deliverables with qty/unit price, paid/
  due, two signature areas); a new `clients-page.tsx` search input wired to the new search
  endpoint; a new Office Expense Register list/create page (same shape as the Subscription Register
  or Asset list); one new reusable `<BrandLogo>` (or similar) component consumed by Login, App
  Shell, Dashboard, Reports, Client pages, and the Invoice print view — built once, not per-page.

- **Reused infrastructure (must not be duplicated):** Journal/Transaction Engine (`recordExpense`)
  for Office Expense posting; `EntityTagPicker` for Client Tags; `window.print()` + Tailwind
  `print:` variant for the invoice print view; `lib/csv-export.ts` for any Client/Deal/Office
  Expense CSV export; the Vendor↔Bill sibling-module pattern (own repository, own UnitOfWork, own
  numbering discipline) as the structural template for Deal and OfficeExpense; the existing
  `DueStatusBadge`/`DueWidget` generic components if a Dashboard widget for Deal/Invoice due status
  is wanted later (not committed to here).

- **New infrastructure:** none beyond new database tables/columns and the one new frontend
  `<BrandLogo>` component — no new library dependency of any kind (no PDF, no Excel, no file
  storage, no scheduler) is introduced by this module, per the deferral list above.

- **Migration impact:** one new table (`Deal`, plus its own number counter if Deal gets a
  human-readable reference number — an open question, since the founder's decision text doesn't
  request one and Deals may not need Trigger-assigned numbering the way Invoices/Bills do), one new
  table (`OfficeExpense`), one new child table if deliverables are structured (`DealDeliverable`),
  additive columns on `Client` (5-6 nullable fields), `Invoice` (`dealId`), `InvoiceLine`
  (`quantity`/`unitPrice`, both optional), `Receipt` (`method`/`note`, both optional) — every
  existing column, trigger, and business rule (BR-05 invoice numbering, BR-10 due date, BR-15/RV-08
  VAT, the Receipt overpayment guard) stays untouched. Follows the standard Migration Review Rule
  (generate `--create-only`, review line-by-line, `verify:rollback` drill extended, apply only after
  explicit founder approval) exactly as every prior roadmap item did — not a departure from process.

- **Complexity:** High — explicitly framed by the founder as "CRM + Project Management + Accounting
  together," a genuine business-operations layer on top of the accounting foundation, not a small
  enhancement to the already-shipped Client Due module. The locked scope above and the deferral list
  keep it from becoming larger than that framing already implies.
- **Dependencies:** Builds on Client Due (item 5, done), Tags (item 1, done), Timeline/event catalog
  (done), Audit Trail (item 3, done), and the existing Report Service / CSV export / Print
  infrastructure — all confirmed reusable as-is by the research report.
- **Risks:** Migration risk from the new `Deal` table and the `Invoice.dealId` backfill for existing
  rows; UI-complexity risk from Client-profile information density, mitigated by the explicit
  UI/UX requirement above; the still-open small questions flagged inline in the plan (Deal
  reference-numbering, `contactInfo` fold-in, Activity/History's persistence mechanism, deliverables-
  as-structured-vs-freeform) should be resolved during the actual build's own research/DB-design
  step, not assumed.
- **Suggested order:** Thirteenth in the recommended sequence — founder's explicit placement, after
  Budgets and Tax/VAT (items 11-12), not before. Reason: the roadmap's current priority remains
  completing the core accounting engine and financial controls; Client Management is an operations
  layer, not a prerequisite for accounting correctness, so the accounting-focused sequence stays
  intact ahead of it. Decisions are locked now so implementation can start immediately whenever the
  founder chooses to reach this item — this round did not reorder the sequence.

### 13. Documents Vault (Architecture §23) — ✅ DONE (2026-08-10)

**Status as of 2026-08-10: built and live-verified in a real authenticated browser session.**
Research report (14-point: what V1 requires, what's reusable, what's missing, which entities,
storage strategy, metadata, upload/view/download/archive/delete behavior, access control, PDF/
signature scope, file limits, DB/API/frontend changes, ambiguities, deferrals) → founder locked the
simplest of the options presented →
built exactly that scope, no expansion. 579 backend / 377 frontend tests passing, 0 regressions;
`verify:rollback` PASS (13 migrations); `verify:audit-trail` PASS (1,293 rows, unbroken); `audit:db`
PASS (9 passed, 1 pre-existing unrelated warning, 0 failed). No bugs found during live verification.
See DECISIONS.md for the locked-decision writeups and CHANGELOG.md for the complete outcome.

**Locked scope — build now:** Local disk storage only (`DOCUMENTS_STORAGE_DIR`, gitignored) — no
S3/AWS/Cloudinary dependency. 10 MB max file size; a strict allowlist (PDF, JPG/JPEG, PNG, WEBP,
DOC/DOCX, XLS/XLSX, CSV), extension AND declared MIME type both validated. Drag-and-drop and
click-to-browse upload only. No unclassified-uploads inbox — every upload selects its linked record
up front ("Select Record → Upload → Saved"). DM-04's checksum/version fields stored on every row,
but no version-history UI — a replace is archive-old-then-upload-new. UI integration on Client,
Deal, Invoice, Vendor, Bill, Office Expense, and Asset (Office Expense has no per-record detail page,
so its Documents section is a per-row dialog instead of a page). Access control is the existing
`requireFounder` gate only; the physical storage path is never exposed — only reachable through the
authenticated `/documents/:id/download` endpoint.

**Explicitly deferred:** Email-in and mobile-camera-capture ingestion (DM-03's other two methods); a
separate unclassified-uploads inbox screen; a full version-history UI; OCR; full-text search; storage
analytics/quota dashboards; e-signature; PDF generation (stays Export/Accountant Pack's job, item
15); any background worker, scheduler, or notification; Journal Entry UI integration (the backend
stays fully entity-agnostic, so this is purely a UI scope cut).

- **Backend:** `documents` table (purely additive migration, one new table, mirroring `EntityTag`'s
  polymorphic pattern exactly); `lib/document-storage.ts` (allowlist validation, checksum, disk I/O);
  reuses the already-registered `@fastify/multipart` plugin.
- **Frontend:** A generic `DocumentList`/`UploadDocumentDialog` pair, dropped into seven entity
  pages, mirroring `EntityTagPicker`'s own "generic component, entity-agnostic" precedent.
- **Complexity:** Medium, as actually scoped — the storage-infrastructure decision (the roadmap's
  own "Medium-High" driver) resolved to the simplest option (local disk), with no new dependency.
- **Dependencies:** Benefited from Asset Register (item 7), Client/Vendor Due (items 5-6), and Deal/
  Invoice/Office Expense (item 12) all already existing as attachment targets.
- **Risks:** Low for what was built — local disk is a straightforward addition to a system already
  designed around a single self-hosted server (SEC-04); BK-05's "the vault backs up alongside the
  database" is naturally satisfied by local disk living on the same backed-up machine.
- **Suggested order:** Thirteenth — completed in that position.

### 14. Backup Engine (Architecture §29) — ✅ DONE (2026-08-11)

**Status as of 2026-08-11: built and live-verified against the real database.** Research-only round
first (10-point report: what data needs backup, what already exists, simplest strategy for the
current local/Postgres setup, storage location, manual-vs-scheduled, restore mechanics, integrity
verification, Documents Vault inclusion, corrupted-backup handling, minimum UI) → founder locked the
simplest of the options presented → built exactly that scope, no expansion. Full backup lifecycle
live-verified: `backup:create` against the real database (33 tables, 1,580 rows, 1 document) →
`backup:verify-drill` restored the bundle into a disposable scratch database and confirmed all 33
table row counts match exactly and the Trial Balance reconciles (total debit = total credit) →
Documents Vault file decrypted and checksum-verified. `audit:db` and `verify:audit-trail` both PASS
on the real database afterward, confirming it was never touched. 610 backend tests passing (17 new),
377 frontend passing, 0 regressions. No migration this round (no new database model). See
DECISIONS.md for the locked-decision writeups and CHANGELOG.md for the complete outcome.

**Locked scope — build now:** Prisma-native logical export (no `pg_dump`/Docker dependency) — every
application table read/written through the same Postgres connection Prisma already has. AES-256-GCM
encryption with a dedicated `BACKUP_ENCRYPTION_KEY` (separate from `MFA_ENCRYPTION_KEY`), key from
environment configuration only, never stored inside the backup. Local disk storage
(`BACKUP_STORAGE_DIR`, default `storage/backups`, gitignored), separate from both
`DOCUMENTS_STORAGE_DIR` and the Postgres Docker volume. Manual CLI only — no scheduler, cron, or
background worker; the founders run `npm run backup:create` themselves, ideally daily when the
system is in active use. Historical backups are kept; no automatic retention/deletion in V1. Restore
is CLI-only (`npm run backup:restore`) and requires direct server access plus both founders agreeing
out-of-band before running it — this access requirement IS the safeguard for BK-06/BR-07; no new
`Confirmation` model, approval API, or UI workflow was built. `npm run backup:verify-drill` restores
a bundle into a disposable scratch database (mirroring `verify-rollback.ts`'s own scratch-database
discipline) and checks it against a Trial Balance, satisfying BK-04's quarterly restore-drill intent
as an on-demand command rather than a scheduled job.

**Explicitly deferred/not built:** Backup dashboard or Settings-page UI; `backups_log` table (the
Dev Spec's own schema sketch — decided against, since CLI console output already reports success/
failure and location); scheduler/cron/background worker; email/push notifications; cloud/S3 storage;
automatic second-location/second-machine sync (the founder copies important bundles to a separate
drive manually when needed); retention automation; dual-founder in-app approval workflow.

- **Backend:** `lib/backup-encryption.ts` (AES-256-GCM, buffer-based, mirrors
  `lib/mfa-encryption.ts`'s pattern with its own dedicated key); `lib/backup.ts` (table export/
  restore, a hand-maintained FK-dependency-ordered table list ground-truthed against the live
  database's actual constraints — the same trade-off `verify-rollback.ts`'s own migration list
  already makes; row value serialization tagging Decimal/Date/BigInt so money amounts round-trip
  exactly, never through floating point; the three identity-generating triggers — journal reference
  numbers, invoice numbers, bill numbers — are disabled for the duration of a restore transaction so
  historical values are preserved verbatim, then re-enabled; every other trigger, including the
  balance and immutability rules, stays enabled during restore as a free extra integrity check).
  Three CLIs: `backup-create.ts`, `backup-restore.ts`, `backup-verify-drill.ts`. No new frontend, no
  new database model.
- **Complexity:** Low-Medium, as actually scoped — matched the roadmap's own estimate. The real
  engineering weight ended up in restore correctness (FK ordering, enum/uuid/jsonb column casts, and
  Postgres's deferred-constraint-trigger interaction with `ALTER TABLE`), not in operational/DevOps
  setup, since the Prisma-native approach needed none.
- **Dependencies:** Followed Documents Vault (item 13) so backups cover vault files per BK-05, as
  the roadmap anticipated.
- **Risks:** Addressed — the risk this item flagged (real financial data with zero backup coverage)
  is now closed for the mechanism itself. The founder's own manual backup cadence and manual
  second-location copying remain operational disciplines outside this system's control.
- **Suggested order:** Fourteenth by dependency ordering — completed in that position, immediately
  after the founder's own explicit pivot to hardening work (Backup Engine → full-system audit →
  UI/UX cleanup) once the core V1 business features were judged complete.

### 15. Export / Accountant Pack (Architecture §25, XP-01)

- **Backend:** bundles already-existing backend-verbatim reports (Trial Balance, Founder Equity
  Statement, P&L, Asset Register, reconciliation archive) into one branded package; likely needs a
  PDF generation library decision (a new dependency, evaluated then, not now).
- **Frontend:** an "Export Accountant Pack" trigger with a report-selection UI.
- **Complexity:** Medium — mostly integration; carries no new financial-computation risk since it
  only bundles reports that already compute their own numbers.
- **Dependencies:** P&L (item 8), Asset Register (item 7), and ideally Bank Reconciliation (item 4)
  should exist first, or the "pack" is thin.
- **Risks:** Low.
- **Suggested order:** Fifteenth, once enough underlying reports exist for the pack to be worth
  building.

### 16. Rollback Verification Test (Phase 1A technical debt, `PHASE-1A-RELEASE.md`) — ✅ DONE (2026-07-19)

- **Backend only:** formalize the apply → rollback → reapply drill against a disposable database
  as a repeatable, documented test/script. No frontend.
- **Complexity:** Low.
- **Dependencies:** None.
- **Risks:** None to the product — pure verification. Leaving it open is itself the risk (an
  un-drilled rollback path for a live financial database).
- **Suggested order:** Cheap enough to slot in anywhere; recommend doing it early (see the overall
  sequence below) since every migration in Tiers 1-2 above benefits from a rollback path that's
  actually been exercised, not just assumed to work.
- **Outcome:** Completed as the first roadmap item executed. Hand-written `rollback.sql` added
  alongside each of the two applied migrations; `npm run verify:rollback`
  (`apps/api/src/cli/verify-rollback.ts`) runs the full drill against a disposable scratch
  database, never the real one — schema/trigger/function snapshot plus a functional smoke check
  (balanced entry posts, unbalanced entry rejected, immutability enforced, reference numbers
  assigned), taken before rollback and again after reapply, asserted identical. Passed twice
  (repeatability check). Real database confirmed untouched via `audit:db` before and after. See
  `KNOWN-ISSUES.md` "Resolved" and `DECISIONS.md` for the one tooling finding (`prisma migrate
resolve --rolled-back` only supports failed migrations, not intentional rollback of a healthy
  one — worked around via a direct `_prisma_migrations` row delete).

---

## Tier 3 — Nice to Have

Genuine V1 scope per the locked Architecture, but each item here is a rollup or enhancement over
data that Tier 1/2 produce — building any of them earlier would mean shipping against incomplete
inputs.

### 17. Goals (Architecture §17)

- **Backend:** `goals` + `goal_progress_snapshots` tables; progress computed against relevant
  ledger figures, reusing Budgets' (item 10) aggregation pattern.
- **Frontend:** Goals creation/tracking UI, the Goals Progress widget, a goal-attainment-history
  report.
- **Complexity:** Medium.
- **Dependencies:** Benefits from Budgets (item 10) existing for its aggregation pattern.
- **Risks:** Low.
- **Suggested order:** Sixteenth, first in Tier 3.

### 18. Financial Health Score (Architecture §18)

- **Backend:** a weighted scoring service combining Runway (existing), Budget adherence, Goal
  progress, Reconciliation status, and Client/Vendor Due aging (per §18.2's "what feeds it"),
  founder-adjustable weights, and the scoring bands from §18.3.
- **Frontend:** the Financial Health Score widget and a Financial Health trend report.
- **Complexity:** Medium-High — not because any one input is hard, but because it is a genuine
  rollup with a hard dependency on nearly everything above.
- **Dependencies:** **Hard dependency** on Bank Reconciliation (4), Client/Vendor Due (5-6),
  Budgets (10), and Goals (17) all existing first. Building it earlier means shipping a score
  computed from partial inputs, which undermines the entire point of the feature.
- **Risks:** Medium. A "financial health score" carries implicit authority a founder will trust at
  face value — it must be transparent about which inputs feed it and how they're weighted (DW-02:
  "no widget introduces new data") so it doesn't become an opaque number nobody can audit.
- **Suggested order:** Seventeenth — only after its full input set exists.

### 19. AI Insights Engine (Architecture §19)

- **Backend:** rule-based insight generation (§19.2's own "honest scope" explicitly rules out
  ML/AI in the literal sense for V1 — it is a pattern-rule engine over Budget/Goal/Reconciliation/
  Health Score data) producing plain-language observations.
- **Frontend:** the AI Insights Feed widget.
- **Complexity:** Medium — genuinely simpler than the name suggests, since it's rule-based, but the
  rule set itself needs real design work to be useful rather than noisy.
- **Dependencies:** **Hard dependency** on Financial Health Score (18), Budgets (10), and Goals
  (17) — it generates insights from their data, so it is architecturally required to be last.
- **Risks:** Low-Medium. The main risk is generating generic or unhelpful insights; recommend
  founder input on which specific patterns are actually worth surfacing before building the rule
  set, rather than guessing.
- **Suggested order:** Nineteenth — last, by both dependency and design necessity.

---

## Full-System Security & Integrity Audit (2026-08-11) — ✅ DONE

Not one of the 18 numbered roadmap items above — the second step of the founder's own
2026-08-10 post-item-13 strategic pivot (Backup Engine → **full-system security/integrity audit**
→ UI/UX cleanup), run once the founder judged V1's core business features complete. Research/
audit-only round first (11 areas: Authentication & MFA, Authorization, Financial Integrity, Audit
Trail, Database & Migration Safety, Backup & Restore, Documents Vault, API Security, Frontend
Security, Environment/Secrets, Data-Loss Scenarios — findings classified 🔴 CRITICAL / 🟠 IMPORTANT
/ 🟡 MINOR / 🟢 PASS) → founder locked the fix order → fixed exactly the CRITICAL/IMPORTANT findings,
no scope expansion, no enterprise-grade complexity added. See DECISIONS.md's 2026-08-11 entries for
the full audit findings and locked fix order, and CHANGELOG.md for the complete outcome.

**Fixed:**

1. **`docker-compose.yml`** (🔴 CRITICAL) — removed the committed default Postgres password
   fallback (now required, fails fast if unset); bound the Postgres port to `127.0.0.1` only. Also
   rotated the actual local dev password off the placeholder value it had silently been left at.
2. **WebSocket MFA gate** (`routes/ws.ts`, 🟠 IMPORTANT) — now enforces the same `mfaVerified`
   check every REST route already enforces; a password-only provisional token can no longer open
   the realtime event feed.
3. **Failed-login audit logging** (`routes/auth.ts`, `events/catalog.ts`, 🟠 IMPORTANT) — `auth.
login.failed` no longer stores the raw attempted `name` string (a realistic autofill mistake
   could have put a real password into this immutable table); stores only whether it matched a
   known founder.
4. **Backup manifest path validation** (`lib/backup.ts`, 🟠 IMPORTANT) — every document's
   `storageKey`/`file` is now validated (no path separators, no `..`, no absolute path, and must
   match what the `storageKey` alone deterministically maps to) before use in any filesystem path,
   closing a path-traversal gap in a tampered/crafted `manifest.json`.
5. **Reconciliation transaction composition** (`services/reconciliation-service`, 🟠 IMPORTANT) —
   `acceptCorrection`/`resolveDuplicate` now compose their journal write(s) and their
   `ReconciliationMatch` update(s) into one atomic transaction (new `ReconciliationUnitOfWork`,
   mirroring `ReceiptUnitOfWork`'s established pattern), closing the gap where a crash mid-sequence
   could leave the ledger correctly changed while the match row stayed stuck `PENDING`.

**Deferred, by explicit founder instruction:**

- **Profit/Loss Allocation sweep** (`EquityEngine.allocateProfitOrLoss`) — confirmed to have zero
  call sites anywhere in the running system (built and unit-tested, never wired to any route/CLI).
  Not a security bug; a functional-completeness gap. Recorded as **intentionally dormant** — not
  implemented or wired this round.
- Every 🟡 MINOR finding (MFA opt-in-vs-"mandatory" doc comment, unused `JWT_REFRESH_SECRET`
  config, a cosmetic `Number()` sign-check idiom, a rare-but-safe-by-construction rounding edge
  case, a dead event-catalog union member) — left as documented, non-urgent notes, no code change.

**Verification:** 614/618 backend tests passing (4 skipped by design gating; 11 apparent failures
on one run were confirmed pure parallel-test/live-DB serialization contention — a clean immediate
re-run passed 614/618, same total, no code fix involved), 377/377 frontend passing. `verify:
rollback` PASS (13 migrations — no migration this round). `audit:db` PASS (9 passed, 1 pre-existing
unrelated warning, 0 failed). `verify:audit-trail` PASS (1,401 rows, unbroken). Full `backup:create`
→ `backup:verify-drill` lifecycle re-verified clean after every fix. Reconciliation's atomicity was
proven directly against the live database (4 new tests: a successful correction/duplicate-resolution
each commits its journal write(s) and match update together; a simulated failure on the match-update
step correctly rejects the whole operation and leaves the match `PENDING`, never silently resolved).
Typecheck and lint clean across `apps/api` and `apps/web`.

---

## UI/UX Cleanup Pass (2026-08-11) — ✅ DONE

Not a numbered roadmap item — the third and final step of the founder's 2026-08-10 post-item-13
strategic pivot (Backup Engine → full-system security/integrity audit → **UI/UX cleanup**), run once
the audit's fixes landed. Founder gave a 12-point checklist (white/cream theme, branding consistency,
mobile responsive, simple navigation, remove unnecessary UI/fields/buttons, plain-language labels,
exactly one primary action per page/dialog, more whitespace/clean typography, no unnecessary charts/
animations/enterprise-style UI, an easy-to-follow Client→Deal→Invoice→Payment workflow, one visual
language across Reports/Expenses/Budgets/Subscriptions, consistent branding in invoice/print/export)
with a binding constraint: **no functionality change, cosmetic/structural only.** A 4-agent parallel
read-only audit ran first across all ~40 page files plus shared components before any edit, producing
concrete file:line findings. See [`DECISIONS.md`](DECISIONS.md)'s 2026-08-11 entries for the full
locked decisions and [`CHANGELOG.md`](CHANGELOG.md) for the complete outcome.

**Delivered:** light-mode theme tokens warmed from true-neutral white/gray to a soft cream (dark
mode/text ink/brand accent untouched); the 16-link flat top nav replaced with a grouped left sidebar
(desktop) that becomes a hamburger-triggered off-canvas drawer (mobile), the identical link markup
shared between both rather than duplicated; `Button`/`Input`/`Select` bumped to the Design System's
own already-documented 44×44px touch-target minimum; ~20 files' worth of audit-driven consistency
fixes (stray `CardTitle` size overrides, an inconsistent Archive-button color, missing responsive
breakpoints, raw internal IDs used as button labels); every internal business-rule code (`BR-10`,
`BR-05`, `BR-15`, `BR-19`, `DL-01`) and architecture citation removed from founder-facing text;
`BrandLogo` (previously wired into only Login/App Shell despite its own doc comment) fixed and wired
into the Invoice print view and all 5 report pages' print headers, which previously had no Nimikh
branding at all.

**Explicitly not touched:** any business logic, API contract, database schema, or backend code —
this round is `apps/web` only, confirmed via a clean `git status` scope check. No new npm dependency.

**Verification:** 377/377 frontend tests passing (6 files needed a `useTheme` mock added once
`BrandLogo` reached pages that hadn't needed a `ThemeProvider` context before — the same pattern
`login-page.test.tsx`/`app-shell.test.tsx` already used), typecheck and lint clean. No backend tests
affected — no backend files changed. Live-verified 2026-08-11 in a real authenticated browser
session: cream theme confirmed in light mode, dark mode confirmed unaffected; the new sidebar
confirmed grouped/icon'd on desktop and correctly collapsing to a working open/close mobile drawer at
375px; a jargon-fixed dialog confirmed rendering plain-language copy with real data; a report page's
print-only branding header confirmed correctly hidden on-screen.

---

## Recommended Optimal Sequence

Combining tier priority with the dependency notes above (a founder-adjustable starting point, not
a rigid mandate):

```
 1. Rollback Verification Test        (Tier 2, item 16 — pulled forward: cheap,
                                        de-risks every migration below it) — ✅ DONE 2026-07-19
 2. Tags                              (Tier 1, item 1) — ✅ DONE 2026-07-19
 3. MFA / TOTP                        (Tier 1, item 2) — ✅ DONE 2026-07-20
 4. Audit Trail hash-chain + Trace    (Tier 1, item 3) — ✅ DONE 2026-07-20
 5. Bank Reconciliation Engine        (Tier 1, item 4) — ✅ DONE 2026-07-23
 6. Client Due                        (Tier 1, item 5) — ✅ DONE 2026-07-23
 7. Vendor Due                        (Tier 1, item 6) — ✅ DONE 2026-07-23
 8. Company Asset Register            (Tier 1, item 7) — ✅ DONE 2026-07-27
 9. Profit & Loss Report              (Tier 2, item 8 — pulled forward: no dependencies,
                                        could also run as early as step 2 if preferred) — ✅ DONE 2026-07-30
10. Subscriptions & Renewals Register (Tier 2, item 9) — ✅ DONE 2026-07-31
11. Budgets                           (Tier 2, item 10) — ✅ DONE 2026-08-10
12. Tax / VAT Tracking                (Tier 2, item 11) — ✅ DONE 2026-08-10 (VAT Summary
                                        report only; Corporate Tax Provision remains gated
                                        on founder/accountant confirmation)
13. Client Management & Business Ops  (Tier 2, item 12 — originally placed after Budgets
                                        and Tax per founder decision 2026-07-31; pulled
                                        forward and built out of that order by explicit
                                        founder go-ahead the same round the decisions were
                                        locked) — ✅ DONE 2026-08-09
14. Documents Vault                   (Tier 2, item 13) — ✅ DONE 2026-08-10
15. Backup Engine                     (Tier 2, item 14) — ✅ DONE 2026-08-11
16. Export / Accountant Pack          (Tier 2, item 15)
17. Goals                             (Tier 3, item 17)
18. Financial Health Score            (Tier 3, item 18)
19. AI Insights Engine                (Tier 3, item 19)
```

**Two explicit deviations from strict tier order, both flagged inline above and repeated here for
visibility:**

- **Profit & Loss Report (step 9)** has zero dependencies and reuses an already-proven pattern — it
  could move as early as step 2 with no conflict, purely a matter of founder preference for when to
  see it land.
- **Backup Engine (step 15)** is technically simple but protects real financial data with no
  automated backup today. Its low complexity is not a reason to leave it near the end — recommend
  the founder consider pulling it forward, potentially right after Rollback Verification (step 1),
  since both are the same kind of work: verifying the system can recover from a bad day, before
  building more that would need recovering.

**One explicit checkpoint — partially cleared:** Tax / VAT Tracking (step 12)'s VAT-side work
(the VAT Summary report) needed no new rule invention — it reuses the flat-5%-with-exemption
Client-Invoice VAT rule already locked 2026-07-23 — so it was built and shipped 2026-08-10. Its
Corporate Tax Provision half remains explicitly gated: implementation must not begin until the
founder (and, if applicable, an accountant) has confirmed the actual computation rules. The
Architecture mentions the 27.5% post-tax-holiday rate once, with no timing/formula/automation detail
— still not enough to implement blind.

**A second explicit checkpoint — cleared, and the item is now shipped:** Client Management &
Business Operations (step 13) had a research report (2026-08-09) reviewed and every architectural
ambiguity — the Deal-vs-Invoice relationship, Office Expense Register's module-vs-wrapper question,
the Timeline/TL-01 conflict, and the rest — resolved by explicit founder decision (see DECISIONS.md).
The founder then gave an explicit go-ahead to build ("Proceed with the approved implementation
plan... Follow the project's standard workflow"), and the item was built, tested, and live-verified
the same round — see item 12 above and CHANGELOG.md for the full outcome. Built out of this
document's own recommended sequence order (which placed it after Budgets/Tax) by that explicit
founder instruction, not a silent reordering.

---

**This document does not authorize any implementation.** Per the founder's instruction, no code has
been written. The next step, when the founder is ready, is to pick a starting point from the
sequence above (or reorder it) and issue an explicit build directive — the same pattern used for
every module built so far this session.

---

**Last Updated:** 2026-08-10 (item 13, Documents Vault, built and live-verified. Item 11's VAT
Summary report built and live-verified; Corporate Tax Provision remains gated on founder/accountant
confirmation)
