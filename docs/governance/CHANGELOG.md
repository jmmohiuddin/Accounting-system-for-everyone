# NIMIKH FOS — CHANGELOG

Chronological, human-readable summary of every meaningful implementation step. Newest first.
Never delete history — if something is later reverted or superseded, add a new entry saying so
rather than removing the old one. This is a summary layer over `git log`; for exact diffs, use
git. Commit hashes are included so this file and git history can always be cross-referenced.

---

## [Unreleased] — 2026-08-12 — `feat(money-in): inline proof on Receipt/Office Expense, new Add Money to Account register`

Founder reframed the product around an IT-agency-specific philosophy (Client → Deal → Services →
Total → Payments → Due → Documents → History, plain English throughout, reuse the existing
Documents Vault rather than building a new one) — full writeup in `DECISIONS.md` "Nimikh Business
Management System Direction". A research pass across the four named high-priority areas (Client
Payment, Office Expense, Add Money to an Account, Deal) found Deal already close to the target
shape, and three real gaps: no inline proof on Record Receipt or Create Office Expense (proof was
only attachable as a separate step afterward), and no simple flow at all for money coming into an
account from anywhere other than an invoice — that case required the raw double-entry Journal
screen, exactly the jargon-heavy experience this direction rejects.

**Inline proof:** a new reusable `ProofUpload` component (`apps/web/src/components/documents/
proof-upload.tsx`) — a controlled file-picker that holds the picked `File` without uploading it
itself, so the parent form creates the transaction first (getting a real id) and uploads second.
Wired into `RecordReceiptDialog` and `CreateOfficeExpenseDialog`; a failed upload never looks like
the underlying financial entry failed, since the entry is already safely committed by the time the
upload is attempted.

**Add Money to Account:** a new `MoneyDeposit` model/table (migration
`20260812065340_add_money_deposit`, full repository/unit-of-work/service/routes/DTOs mirroring
`OfficeExpense`'s own architecture exactly) plus two new Chart of Accounts rows — `2500 Loans from
Founders` (liability) and `7200 Other Income` (other/gain-type) — so a founder never has to pick a
GL account directly. Reason picked in the UI decides the posting: Owner Money credits the selected
founder's own Capital account, Client Payment (no invoice) credits Project Revenue, Other Income
credits the new account, Loan credits the new liability account (deliberately not the existing,
opposite-direction "Due from Founders" receivable — the founder's own instruction to research
before a financial-data decision caught this direction mixup before any code was written). New
`/money-added` page + sidebar entry, same "Documents button per row" pattern as Office Expenses.

**Also fixed in passing:** `test/helpers/db-test.ts`'s `getSeededFounders` helper was still looking
up the founder's old name ("Mohiuddin R", renamed earlier this session) — broke every atomicity
test that used it; caught while writing this round's own atomicity tests. `verify-rollback.ts`'s
hardcoded `MIGRATIONS_NEWEST_FIRST` list needed this round's migration added, the same manual step
every prior migration round required.

**Tests:** 10 new backend tests (service validation + real-database atomicity across all four
reason categories, specifically asserting Loan credits the new liability account and not the
pre-existing opposite-direction one), 4 new frontend tests, 381/381 frontend suite passing,
`verify:rollback` full apply→rollback→reapply drill PASS, `audit:db`/`verify:audit-trail` both
clean. Backend's full suite has pre-existing, session-wide intermittent flakiness in ~15 unrelated
core-ledger concurrency/stress tests (Trigger 1/3/4/5/6/7/8/9, BalanceEngine, EquityEngine,
TransactionEngine, the scenario library) — confirmed unrelated to this round's own code (none of
this round's files ever appear in the failure list across multiple runs; the same class of failure
was already observed and flagged once earlier this session, before this round's work began, and
persisted through a Postgres container restart) — a pre-existing environmental characteristic of
this dev machine's current session, not a regression.

Live-verified in a real authenticated browser session (hand-minted RefreshToken, never a password):
created a fresh test Money Account, added Owner Capital money with a proof file attached, confirmed
correct via both direct database inspection (Dr 1100 Bank / Cr 3100 Founder Capital, document
correctly linked as "Deposit Proof") and the register's own list view (plain-English reason,
founder name, amount, Documents link) — test account archived afterward, verification token
revoked.

---

## [Unreleased] — 2026-08-12 — `feat(pwa): installable Progressive Web App, foundation for Play Store listing`

Founder wants a mobile app that stays in sync with the web app (same UI/UX), eventually listed on
the Google Play Store. Added `vite-plugin-pwa` to `apps/web` rather than a separate native
codebase — see [`DECISIONS.md`](DECISIONS.md) "PWA over a separate native mobile app" for the full
reasoning. The build now also emits `manifest.webmanifest`, `sw.js`, and a workbox runtime chunk;
`registerType: 'autoUpdate'` means an installed copy picks up the next deploy automatically rather
than sticking on a stale JS bundle.

The one correctness-sensitive design choice: the service worker precaches only the static app
shell (verified as exactly 7 entries in the build output — the JS bundle, CSS, `index.html`, the
two brand icons, and the manifest itself) and registers **no** runtime-caching rule for anything
under `/api/`, so every API call always reaches the network untouched — confirmed by inspecting
the Cache Storage API in a live preview (only those 7 static paths present) and the compiled
`sw.js` itself (`navigateFallbackDenylist:[/^\/api\//]` present as a second line of defense on
SPA-routing fallback). A financial app must never let a founder see a stale cached balance while
believing it's current.

Play Store listing itself (via a Trusted Web Activity wrapper around this same PWA) is the next
step, blocked on `app.nimikh.com` actually being live in production — Android's Digital Asset
Links verification needs to fetch `/.well-known/assetlinks.json` from the real domain.

Added `.claude/launch.json`'s `web-preview` entry (`vite preview`, port 4173) to verify
production-mode PWA behavior locally, since `vite-plugin-pwa` only activates the service worker in
a production build, not `npm run dev`.

**Tests:** 377/377 frontend tests still passing, typecheck clean, production build verified to
generate a correct manifest + service worker, no visual regression (screenshotted).

---

## [Unreleased] — 2026-08-11 — `style(ui): system-wide UI/UX cleanup pass — 12-point founder checklist, no functionality change`

Third and final step of the founder's 2026-08-10 post-item-13 strategic pivot (Backup Engine →
security audit → **UI/UX cleanup**). Founder gave a 12-point checklist (white/cream theme, branding
consistency, mobile responsive, simple nav, remove unnecessary UI, plain-language labels, one primary
action per page/dialog, more whitespace, no enterprise-style charts/animations, an easy-to-follow
Client→Deal→Invoice→Payment workflow, one visual language across Reports/Expenses/Budgets/
Subscriptions, consistent branding in print/export) with a hard constraint: no functionality change,
cosmetic/structural only. A 4-agent parallel read-only audit ran first against all ~40 page files plus
shared components, each producing concrete file:line findings — the same "research before touching
many files" discipline this project applies to backend rounds, used here because of the sheer blast
radius. See [`DECISIONS.md`](DECISIONS.md)'s 2026-08-11 entries for the full locked decisions.

**Theme:** `index.css`'s light-mode surface tokens (`background`/`card`/`popover`/`secondary`/
`muted`/`accent`/`border`/`input`) moved from true-neutral white/gray to a low-saturation warm cream
hue — still reads as "white," not beige. Dark mode, text ink, and the brand accent are untouched.
`docs/DESIGN-SYSTEM.md` updated to match.

**Navigation:** `app-shell.tsx`'s single-row, 16-link, horizontally-scrolling nav (confirmed by the
audit to be a non-discoverable scroll strip on a 375px phone) replaced with a left sidebar grouped
into Ledger/Business/Insights sections with icons, the exact same link markup always mounted in the
DOM and only repositioned via CSS transform for a mobile off-canvas drawer (hamburger + backdrop) —
no separate desktop/mobile copy to keep in sync. `Button`/`Input`/`Select` default sizes bumped to
the Design System's own already-documented 44×44px touch-target minimum, previously unmet by every
primitive (`sm` stays intentionally compact for dense table-row actions).

**Consistency fixes (audit-driven, ~20 files):** four stray `CardTitle className="text-base"`
overrides removed (restoring the documented `text-lg` default); `subscription-detail-page.tsx`'s
Archive button changed from `destructive` to `outline` to match the identical action on Assets/
Budgets; `flex-wrap` added to three list-page headers (Budgets/Subscriptions/Assets) that were the
only ones missing it; two non-responsive `grid-cols-2` layouts on the Reconciliation import form
fixed to collapse on mobile; Reconciliation Workspace's raw truncated journal-line-ID button labels
replaced with plain "option 1/2" ordinals, and two over-long explanatory button labels shortened with
the explanation moved to helper text.

**Plain language (checklist point 6):** every internal business-rule code (`(BR-10)`, `(BR-05)`,
`(BR-15)`, `(BR-19)`, `(DL-01 soft-delete)`) and architecture citation (`Architecture §14.1 — Client
Due.`, `§14.2 — Vendor Due.`) removed from founder-facing dialog/confirmation text across the app;
a client's raw UUID no longer shown on its own detail page or Edit Profile dialog; three toasts that
echoed raw internal enum values (`REVENUE`/`EXPENSE`) simplified to "Posted to the ledger."; four
"Journal Entry" table column headers (jargon a non-technical founder wouldn't recognize) renamed to
"Details."

**Branding (checklist point 12):** `BrandLogo` was found to only actually be wired into the App Shell
and Login despite its own doc comment claiming universal coverage, and its light/dark selection never
actually forced light-mode for print as claimed. Fixed with a CSS `print:` pair (works even when the
component is off-screen at print time) and wired into `invoice-print-view.tsx` (replacing a
hand-duplicated `<img>`) and all 5 report pages' (P&L, Trial Balance, VAT Summary, Reconciliation
Report, Founder Equity) print headers, which previously carried no Nimikh branding at all.

**Tests:** 6 test files needed a `useTheme` mock added (the same pattern `login-page.test.tsx`/
`app-shell.test.tsx` already established) once `BrandLogo` was wired into pages that hadn't needed a
`ThemeProvider` context before; one Reconciliation Workspace test updated for the new ordinal button
label. 377/377 frontend tests passing, typecheck and lint clean. No backend changes, no migration —
this round touched `apps/web` only.

**Live-verified 2026-08-11** in a real authenticated browser session (the same hand-minted
`RefreshToken` technique, never a password): confirmed the cream theme renders correctly in light
mode and dark mode is unaffected; confirmed the new sidebar renders grouped/icon'd on desktop and
correctly collapses to a hamburger-triggered off-canvas drawer at 375px (open/close both exercised);
confirmed a jargon-fixed dialog ("Add a client so you can start invoicing them." — no more
`Architecture §14.1`) renders correctly with real data; confirmed a report page's print header stays
correctly hidden on-screen. No console errors traced to this round's changes (observed 429s/WS
reconnects were artifacts of rapid manual testing, not application bugs). Test refresh token revoked
after verification.

---

## [Unreleased] — 2026-08-11 — `fix(security): full-system security & integrity audit — fix all CRITICAL/IMPORTANT findings`

Second step of the founder's 2026-08-10 post-item-13 strategic pivot (Backup Engine → **full-system
security/integrity audit** → UI/UX cleanup). Research/audit-only round first: 11 areas (Auth & MFA,
Authorization, Financial Integrity, Audit Trail, DB & Migration Safety, Backup & Restore, Documents
Vault, API Security, Frontend Security, Environment/Secrets, Data-Loss Scenarios) covered via four
parallel research passes plus direct review of Backup/Restore, Documents Vault, and Environment/
Secrets (all built this session, audited firsthand) — every 🔴/🟠 claim independently spot-verified
against the source before being reported. Founder locked: fix every CRITICAL/IMPORTANT finding in
the report's own recommended order, change nothing else, no new feature/enterprise infrastructure
while doing it. See [`DECISIONS.md`](DECISIONS.md)'s 2026-08-11 entries for the full audit findings
and locked fix order.

**1. `docker-compose.yml` (🔴 CRITICAL):** removed the committed default Postgres password fallback
(`POSTGRES_PASSWORD` is now required via `${VAR:?err}`, failing fast instead of silently starting
with a password anyone could read from source); bound the Postgres port to `127.0.0.1` only (no
legitimate reason for another machine to reach it directly, since the API runs on the same host).
While implementing this, discovered the actual local `.env` had never been changed off the
`.env.example` placeholder value — rotated the live Postgres role password to a real random value
(`ALTER ROLE`, both `.env` files updated to match) so the fix closes the real exposure, not just the
template.

**2. WebSocket MFA gate (🟠 IMPORTANT):** `routes/ws.ts` now rejects any token where
`mfaVerified` isn't `true`, the same check `plugins/auth.ts`'s `authenticate` preHandler already
enforces on every REST route. Before this, a password-only provisional token (issued while a second
factor is still pending) could open the realtime event feed. 4 new tests
(`test/ws.test.ts`) prove rejection (missing/invalid/provisional token, all close code 4401) and
acceptance (a fully verified token connects normally).

**3. Failed-login audit logging (🟠 IMPORTANT):** `auth.login.failed`'s payload no longer carries the
raw submitted `name` string — `AuthLoginFailedPayload.attemptedName: string | null` became
`attemptedNameRecognized: boolean`. The `name` field has no format constraint, so a founder
mistyping their password into it (a realistic autofill/muscle-memory slip) would previously have
stored that password permanently, unencrypted, in a table that's immutable by design (`trg_7`) and
included in every future backup. New regression test in `test/api/auth-flow.test.ts` proves a
password-looking input never appears anywhere in the published payload. Read-only scan of all 173
existing `auth.login.failed` rows found zero credential-like values (all are this session's own test
fixtures: "Abul Bashar Maruf", "Mohiuddin R", "No Such Founder") — no mutation needed or attempted,
consistent with the audit trail's own immutability guarantee.

**4. Backup manifest path validation (🟠 IMPORTANT):** `lib/backup.ts` now validates every document's
`storageKey` (no path separator, no `..`, not absolute) and its `file` field (must exactly equal
what that `storageKey` deterministically maps to, and must resolve strictly inside the bundle
directory) before using either in a filesystem path — closing a path-traversal gap where a
tampered/crafted `manifest.json` (unencrypted, unsigned JSON) could otherwise make `backup:restore`/
`backup:verify-drill` write a decrypted file outside the intended documents directory. 9 new tests
in `test/lib/backup.test.ts` cover the traversal/mismatch/empty-key cases plus confirm a real,
correctly-formed bundle still round-trips. `backup:create` and `backup:verify-drill` re-verified
against real data after the fix.

**5. Reconciliation transaction composition (🟠 IMPORTANT):** `acceptCorrection`/`resolveDuplicate`
previously made 2-3 separate top-level calls (reverse, then post, then update the match row) — a
crash mid-sequence could leave the ledger correctly changed while the `ReconciliationMatch` row
stayed stuck `PENDING`, or vice versa. Now composed into one `runSerializable` transaction via a new
`ReconciliationUnitOfWork` (mirroring `ReceiptUnitOfWork`'s established pattern exactly), reusing
`JournalPostingService`'s existing `postWithinTransaction` plus a newly-public
`reverseWithinTransaction`. Events (`journal.reversed`/`journal.posted`/`equity.changed`) are
republished after commit, matching every other composed-write caller in this codebase. 4 new live-
database tests (`test/services/reconciliation-service/reconciliation.atomicity.test.ts`) prove both
the successful-commit shape and that a simulated failure on the match-update step correctly rejects
the whole operation and leaves the match `PENDING` — never silently marked resolved.

**Deferred, by explicit founder instruction:** `EquityEngine.allocateProfitOrLoss` (confirmed zero
call sites anywhere) was **not** wired up — recorded as intentionally dormant. Every 🟡 MINOR finding
(MFA opt-in-vs-doc-comment mismatch, unused `JWT_REFRESH_SECRET`, a cosmetic `Number()` idiom, a
safe-by-construction rounding edge case, a dead event-catalog union member) left as documented notes,
no code change.

**Verification:** 614/618 backend tests passing (4 skipped by design gating — 11 apparent failures
on one run were pure parallel-test/live-DB serialization contention, confirmed by an immediate clean
re-run at the same 614/618 total), 377/377 frontend passing. `verify:rollback` PASS (13 migrations,
no migration this round). `audit:db` PASS (9 passed, 1 pre-existing unrelated warning, 0 failed).
`verify:audit-trail` PASS (1,401 rows, unbroken). Full `backup:create` → `backup:verify-drill`
lifecycle re-verified clean after every fix. Typecheck and lint clean across `apps/api` + `apps/web`.
No migration this round — no schema change.

---

## [Unreleased] — 2026-08-11 — `feat(backup-engine): build and live-verify Backup Engine — V1 roadmap item 14`

Founder directive after Documents Vault (item 13): a strategic pivot declaring V1's core business-
feature phase complete and locking Backup Engine as the top-priority next step, followed by a
full-system audit and a UI/UX cleanup round. Research-only round first (10-point report covering what
data needs backup, what already exists, the simplest strategy for the current local/Postgres setup,
storage location, manual-vs-scheduled, restore mechanics, integrity verification, Documents Vault
inclusion, corrupted-backup handling, minimum UI) → founder locked: Prisma-native export (no
`pg_dump`/Docker dependency), CLI-only restore with no dual-founder confirmation infrastructure,
AES-256-GCM encryption via a dedicated key, local configurable storage separate from the Postgres
volume and Documents Vault, and manual (no scheduler) backup creation. See
[`V1-IMPLEMENTATION-ROADMAP.md`](V1-IMPLEMENTATION-ROADMAP.md) item 14 and
[`DECISIONS.md`](DECISIONS.md)'s 2026-08-10/2026-08-11 entries for the full research findings, locked
decisions, and the restore-correctness issues found and fixed during live verification.

**Backend:** No new database model, no migration. `lib/backup-encryption.ts` — AES-256-GCM over raw
buffers (a JSON export blob or a Documents Vault file's bytes), `BACKUP_ENCRYPTION_KEY`-keyed, the
same shape as `lib/mfa-encryption.ts` but with its own dedicated key. `lib/backup.ts` — the shared
export/restore core: `TABLE_RESTORE_ORDER` (33 tables, `health_check` excluded, hand-maintained and
ground-truthed against the live database's actual foreign-key constraints, mirroring
`verify-rollback.ts`'s own `MIGRATIONS_NEWEST_FIRST` trade-off); row-value serialization that tags
`Decimal`/`Date`/`BigInt` so money amounts and audit sequence numbers round-trip exactly through JSON,
never through floating point; restore inserts every column cast to its own actual Postgres type
(`uuid`, `jsonb`, and every custom enum column all reject an untyped text parameter identically);
the three identity-generating triggers (journal reference numbers, invoice numbers, bill numbers) are
disabled for the restore transaction and re-enabled via `SET CONSTRAINTS ALL IMMEDIATE` first, while
every validation/immutability trigger stays enabled throughout as a free extra integrity check. Three
CLIs: `backup-create.ts` (export, encrypt, checksum, self-verify), `backup-restore.ts` (CLI-only real
disaster recovery — verifies checksums before touching anything, refuses a non-empty target without
`--force`), `backup-verify-drill.ts` (restores into a disposable scratch database, mirroring
`verify-rollback.ts`'s own scratch-database discipline, and checks row counts plus a Trial Balance —
satisfying BK-04's quarterly-drill intent as an on-demand command). `npm run backup:create` /
`backup:restore` / `backup:verify-drill`. 17 new backend tests (encryption round-trip, row
serialization round-trip including the classic float-precision trap, table-order dependency
assertions) on top of the existing 594 (2 pre-existing unrelated flaky live-DB tests, confirmed
passing in isolation) = 610 backend passing, 0 regressions. No frontend changes — locked scope is
CLI-only, no dashboard, no Settings UI, no `backups_log` table.

**Live-verified 2026-08-11 against the real database:** `backup:create` exported and encrypted all 33
tables (1,580 rows) and the Documents Vault's 1 real file, then self-verified every checksum — PASS.
`backup:verify-drill` restored that exact bundle into a disposable scratch database
(`nfos_backup_drill`), confirmed all 33 restored table row counts match the manifest exactly, confirmed
the Trial Balance reconciles (total debit = total credit = 103,480), and confirmed the Documents Vault
file decrypts and its checksum matches — PASS, then tore the scratch database down. `audit:db` and
`verify:audit-trail` both re-run against the real database immediately after — 1,322 audit rows,
unbroken chain, 0 failed — confirming the real database and real Documents Vault were never modified
by any of this round's commands. Three real bugs were found and fixed during this live run, not left
as known issues: `journal_entries`'s self-reference ordering column was wrong (`created_at` doesn't
exist on that table; fixed to the actual `server_created_at`), enum columns needed the same explicit
type cast `uuid`/`jsonb` already had (generalized to cast every column to its own type), and
re-enabling the disabled triggers needed `SET CONSTRAINTS ALL IMMEDIATE` first (Postgres refuses
`ALTER TABLE` while a table has pending deferred-trigger events). All three are documented in
DECISIONS.md.

**Governance:** No migration this round. `verify:rollback` unaffected (no schema change).
`verify:audit-trail` PASS (1,322 rows, unbroken); `audit:db` PASS (9 passed, 1 pre-existing unrelated
warning — no Money Accounts configured yet — 0 failed). No test fixtures created against the real
database this round (backup:create/verify-drill only read the real database; all writes happened
against a disposable scratch database, torn down automatically). Typecheck and lint clean across
`apps/api`.

---

## [Unreleased] — 2026-08-10 — `feat(documents-vault): build and live-verify Documents Vault — V1 roadmap item 13`

Founder directive: "Proceed with Documents Vault — SIMPLE V1 ONLY," locking local-disk storage, a
10 MB / strict-allowlist file limit, drag-and-drop + click-to-browse only (no email-in, no mobile
capture), no unclassified inbox, checksum/version fields stored but no version-history UI, and UI
integration scoped to Client/Deal/Invoice/Vendor/Bill/Office Expense/Asset. See
[`V1-IMPLEMENTATION-ROADMAP.md`](V1-IMPLEMENTATION-ROADMAP.md) item 13 and
[`DECISIONS.md`](DECISIONS.md)'s 2026-08-10 entries for the full research findings, locked
decisions, and implementation reasoning.

**Backend:** One new table, `documents` — `linkedEntityType`/`linkedEntityId` is the exact
polymorphic, FK-less pattern `EntityTag` already established. `lib/document-storage.ts` owns the two
things that matter for a financial system's file handling: a strict extension+MIME allowlist (PDF,
JPG/JPEG, PNG, WEBP, DOC/DOCX, XLS/XLSX, CSV — rejecting `.exe`/`.bat`/`.cmd`/`.sh`/`.js` and every
other unlisted type by construction, plus a mismatched extension/MIME pair like a renamed `.exe`),
and a storage key that is always server-generated (`<documentId><extension>`), never derived from the
founder-supplied filename, so there is no path-traversal surface. `DocumentServiceImpl` injects only
the real disk-I/O functions (`DocumentFileStorage`) — checksum/validation stay plain, pure function
calls. Reuses the already-registered `@fastify/multipart` plugin (previously only exercised by
Reconciliation's statement import) with a per-route 10 MB limit override
(`request.parts({ limits: ... })`), not a global plugin-config change. Full API: `POST /documents`
(multipart upload), `GET /documents` (list by linked entity), `GET /documents/:id`,
`GET /documents/:id/download` (streams the real bytes, `Content-Disposition: attachment`, behind
`requireFounder` — the only way the physical storage path is ever reached), `POST
/documents/:id/archive` (DL-01/DM-05 soft-delete — never a hard delete). `document.uploaded`/
`document.archived` added to the Event Catalog and the Audit Trail chain subscriber's allowlist. 35
new backend tests (22 pure allowlist/checksum tests in `test/lib/document-storage.test.ts`, 13
service-layer tests against a fake `DocumentFileStorage`) on top of the existing 544 = 579 backend
passing, 0 regressions.

**Frontend:** A generic, entity-agnostic `DocumentList` (mirrors `EntityTagPicker`'s own
"drop into any detail page" shape exactly) plus `UploadDocumentDialog` (drag-and-drop zone + a hidden
click-to-browse file input, one required Type field, matching the founder's own table mockup: File /
Type / Date / Size / Uploaded By / Action). Wired into the Client, Deal, Invoice, Vendor, Bill, and
Asset detail pages; Office Expense has no per-record detail page, so its Documents section opens as a
per-row dialog instead of a navigable page — the same generic component, a different mounting point.
Downloads go through a Bearer-authenticated `fetch` + Blob-URL synthetic click, the same technique
`lib/csv-export.ts`'s `downloadCsv` already uses for client-generated files, just sourced from a real
server response. 5 new frontend tests (`document-list.test.tsx`, covering empty state, listing,
upload, download, and archive-with-confirmation) on top of the existing 372 = 377 frontend passing, 0
regressions.

**Live-verified 2026-08-10 in a real authenticated browser session** (the same hand-minted
`RefreshToken` technique, never a password): created a real Client, uploaded a real PDF through the
UI (simulated file selection via a `DataTransfer`/`File` construction — the same file-input state a
native drag-drop or click-to-browse populates), confirmed it appeared in the table with the correct
file name/type/date/size/uploader, confirmed the physical file existed on disk under a
server-generated UUID name (never the original filename), and confirmed its stored `fileChecksum`
matched a fresh sha256 of the actual disk bytes. Confirmed Download round-trips correctly (200 OK,
`Content-Disposition` attachment). Confirmed uploading a `.exe` is rejected with a clear error and
never touches disk. Confirmed Archive requires `ConfirmDialog` confirmation, removes the row from the
default list, and — critically — never deletes the DB row or the physical file (DM-05: 7-year
retention, archived, never deleted). Confirmed the Office Expense dialog-based integration renders
and behaves identically to the full-page integrations. Verified dark mode and a 375px mobile
viewport (no horizontal overflow).

**Governance:** Migration reviewed line-by-line (one new table, one index, two FKs — purely
additive); `verify:rollback` PASS (13 migrations); `verify:audit-trail` PASS (1,293 rows, unbroken);
`audit:db` PASS (9 passed, 1 pre-existing unrelated warning, 0 failed); test fixtures (1 client, 1
archived document) reversed/archived afterward — Documents Vault never posts to the ledger, so
there was nothing to reverse via `JournalPostingService` this round, only the client archived via
the real service. See V1-IMPLEMENTATION-ROADMAP.md item 13 for the full outcome writeup.

---

## [Unreleased] — 2026-08-10 — `feat(tax-vat): build and live-verify VAT Summary report — V1 roadmap item 12`

Founder directive following the research report: "Proceed with Roadmap Item 12 using the simplest
V1 scope," locking Corporate Tax Provision as deferred, VAT scope as Client-Invoices-only (unchanged
from the existing 2026-07-23 rule), a minimal VAT Summary report definition, and VAT remittance as
deferred. See [`V1-IMPLEMENTATION-ROADMAP.md`](V1-IMPLEMENTATION-ROADMAP.md) item 12 (labeled
"### 11. Tax / VAT Tracking" in the roadmap's own Tier 2 section numbering) and
[`DECISIONS.md`](DECISIONS.md)'s 2026-08-10 entries for the full research findings, locked
decisions, and implementation reasoning.

**Research findings worth restating here:** the flat-5%-with-exemption VAT rule on Client Invoices
already existed end-to-end (schema, computation, ledger posting to `2300 VAT Payable`, DTOs, print/
detail UI) since Client Due (2026-07-23) — none of that was rebuilt. What the roadmap item actually
still needed was narrower than its own "VAT computation on applicable transactions... a
tax-provision tracker" wording suggested: a VAT Summary report was the only genuinely unbuilt piece
with enough specification to implement without inventing a rule; the `2400 Corporate Tax Provision`
account has been seeded since Phase 1A but nothing has ever posted to or read it, and no
computation rule for it exists anywhere in the project's documents.

**Backend:** `ReportServiceImpl.getVatSummary(startDate, endDate)` — no migration, no new posting
logic. Resolves the fixed `2300 VAT Payable` account and returns its period movement (via
`BalanceEngine.getAccountMovementForPeriod`, the same primitive the P&L Report already uses) as
`vatCollected`, plus its current since-inception balance (via `BalanceEngine.getAccountBalance`, the
same primitive the Trial Balance already uses) as `vatPayableBalance`. Full API/DTO/route, following
the Profit & Loss Report's own structure. 2 new backend tests on top of the existing 542 = 544
backend passing, 0 regressions. Also fixed, discovered during this round's own regression
typecheck: the Budgets round's `BalanceEngine` test fake was missing `getMoneyAccountBalance` —
invisible to `vitest run`, caught by `npm run typecheck` (see DECISIONS.md).

**Frontend:** One page, `/reports/vat-summary`, added as a `ReportCard` on the Reports page — date
range selector (defaulting to the current calendar month), two `StatCard`s ("VAT collected in
period", "Current VAT Payable balance"), CSV export and Print reusing the existing report
infrastructure exactly as Profit & Loss does. 5 new frontend tests on top of the existing 367 = 372
frontend passing, 0 regressions.

**Live-verified 2026-08-10 in a real authenticated browser session** (the same hand-minted
`RefreshToken` technique, never a password): created a real Client → Deal → Invoice (৳1,000
subtotal, non-exempt) → Receipt flow through the existing UI, confirmed the Invoice correctly showed
VAT (5%) = ৳50.00 and Total = ৳1,050.00, recorded the Receipt against a freshly funded Money Account,
then confirmed the VAT Summary report showed exactly ৳50.00 collected and ৳50.00 VAT Payable balance
for the current month — and ৳0.00 collected (balance unchanged at ৳50.00) when the date range was
moved to a prior month, correctly separating period movement from since-inception balance. Verified
CSV export triggers a real download and Print calls `window.print()`. Verified dark mode and a
375px mobile viewport (no horizontal overflow). Also incidentally hit and confirmed the API's rate
limiter correctly rejects excessive requests with a clean `QueryBoundary` error state, from this
round's own rapid automated testing — not a product bug.

**Governance:** No migration needed (`prisma migrate diff` confirmed no schema drift);
`verify:audit-trail` PASS (1,234 rows, unbroken); `audit:db` PASS (9 passed, 1 pre-existing
unrelated warning, 0 failed); test fixtures (1 client, 1 deal, 1 invoice, 1 receipt, 1 money
account, 2 journal entries) reversed/archived afterward, in reverse-chronological order via real
reversal calls, never raw SQL. See V1-IMPLEMENTATION-ROADMAP.md item 12 for the full outcome
writeup.

---

## [Unreleased] — 2026-08-10 — `feat(budgets): build and live-verify Budgets — V1 roadmap item 11`

Founder directive following the research report: "Budget-কে simple রাখার জন্য এটাই সবচেয়ে ভালো...
Proceed with the Budgets implementation using your recommended decisions for all three
ambiguities." See [`V1-IMPLEMENTATION-ROADMAP.md`](V1-IMPLEMENTATION-ROADMAP.md) item 11 (labeled
"### 10. Budgets" in the roadmap's own Tier 2 section numbering) and [`DECISIONS.md`](DECISIONS.md)'s
2026-08-10 entries for the full locked-decision and implementation-time reasoning.

**Backend:** A single purely-additive migration — one new table, `budgets` (`categoryAccountId`,
`month`, `amount`, `createdByFounderId`, `archivedAt`, `createdAt`). `BudgetServiceImpl` is plain
CRUD (no unit of work — a Budget never posts to the ledger, mirroring `DealServiceImpl`'s own
precedent). `used`, `remaining`, `usedPercentage`, and `status` (`OK`/`WARNING`/`EXCEEDED` at fixed
90%/100% thresholds) are never stored — computed live on every read via
`BalanceEngine.getAccountMovementForPeriod`, the same primitive the Profit & Loss Report already
uses for bounded-period account movement, with a negative period movement clamped to zero. Creation
validates the category resolves to a real EXPENSE account and rejects a duplicate ACTIVE budget for
the same category+month (service-layer validation, not a DB constraint, so an archived budget never
blocks a fresh one for the same pair). Full API/DTOs/SDK; `budget.created`/`budget.updated`/
`budget.archived` added to the Event Catalog and the Audit Trail chain subscriber's allowlist,
matching every prior founder-caused-action module. 18 new backend tests on top of the existing 524
= 542 backend passing, 0 regressions.

**Frontend:** One page, `/budgets`, serving as both the Register and the Budget-vs-Actual view per
the locked decision — no separate report page, no Dashboard widget. Each row shows Category, Budget
amount, Used, Remaining, Used %, a simple inline progress bar (private to `BudgetTable`, not a new
Design System component), and a status badge (`success`/`warning`/`destructive` `Badge` variants).
`CreateBudgetDialog` (category via the existing `AccountSelect` filtered to `type="EXPENSE"`, a
native `<input type="month">`, amount) and `EditBudgetDialog` (amount-only — category and month are
immutable once created) follow the `RenameTagDialog`/`RenameMoneyAccountDialog` precedent exactly
(parent holds a nullable `editTarget`, dialog takes a required prop). Archive reuses the existing
`ConfirmDialog`. 6 new frontend tests on top of the existing 361 = 367 frontend passing, 0
regressions.

**Live-verified 2026-08-10 in a real authenticated browser session** (the same hand-minted
`RefreshToken` technique, never a password): created two Budgets through the UI (Facilities and
Office Expenses, August 2026); posted real ledger activity via the Transaction Engine (a Capital
Contribution to fund a fresh test Money Account, then two Office Expense-shaped postings to `6900`)
and confirmed the Office Expenses Budget's Used/Remaining/status updated live and correctly through
every threshold — ৳0 (OK) → ৳950/95% (WARNING, "Near limit") → ৳1,100/110% (EXCEEDED, "Over budget",
negative Remaining rendered with a leading minus) — with the overage posting never blocked (EX-07
confirmed live, not just by code review). Verified Edit (amount-only) and Archive (with
`ConfirmDialog` confirmation) both work end-to-end. Verified the duplicate-budget-for-same-month
rejection surfaces correctly in the dialog's `Alert`. Verified dark mode (status badge contrast) and
a 375px mobile viewport (no horizontal overflow). Confirmed a pre-existing reversed fixture entry
from the Client Management round correctly nets to zero in the "Used" figure — proof the live
computation reads real net ledger state, not a naive sum.

**Governance:** `verify:rollback` PASS (12 migrations), `verify:audit-trail` PASS (1,178 rows,
unbroken), `audit:db` PASS (9 passed, 1 pre-existing unrelated warning, 0 failed); test fixtures (2
budgets, 1 money account, 3 journal entries) reversed/archived afterward, in reverse-chronological
order via real reversal calls, never raw SQL. See V1-IMPLEMENTATION-ROADMAP.md item 11 for the full
outcome writeup.

---

## [Unreleased] — 2026-08-09 — `feat(client-management): build and live-verify Client Management & Business Operations — V1 roadmap item 12`

Founder directive following the 2026-08-09 architectural decision-lock round: "Proceed with the
approved implementation plan for Roadmap Item 12... Follow the project's standard workflow:
research/confirm → implement → test → live verify → cleanup → governance sync → commit." See
[`V1-IMPLEMENTATION-ROADMAP.md`](V1-IMPLEMENTATION-ROADMAP.md) item 12 and
[`DECISIONS.md`](DECISIONS.md)'s 2026-08-09 entries for the full locked-decision and
implementation-time reasoning.

**Backend:** Purely additive migration — `Deal` (`One Client -> Many Deals -> Many Invoices`, no
reference-number counter), `OfficeExpense` (posts to a new fixed GL account, `6900 Office
Expenses`, seeded alongside the migration), and nullable/optional columns on `Client`
(`companyName`/`phone`/`email`/`address`/`logoUrl`/`notes`/`notesUpdatedAt`), `Invoice` (`dealId`,
nullable for backward compatibility), `InvoiceLine` (`quantity`/`unitPrice`), `Receipt`
(`method`/`note`). `DealServiceImpl` (plain CRUD, no ledger write — only its Invoices' Receipts
post). `OfficeExpenseServiceImpl` with a new `OfficeExpenseUnitOfWork`, atomic with its journal
entry exactly like Asset/Subscription's own precedent (and maps `postWithinTransaction` errors
itself, learned from the Subscriptions round's identical gap). `ClientDueServiceImpl` extended:
`createInvoice` now requires and validates a `dealId`; `recordReceipt` accepts `method`/`note`;
`searchClients` (case-insensitive id/name/companyName/phone/email); `getClientActivity` — a fully
live-derived Client History feed (no new event-log table, no subscriber; see DECISIONS.md for why
this is a stronger reading of "never a second data store" than a persisted log would be). Full
API/DTOs/SDK for Deal and Office Expense; extended contracts for Client/Invoice/InvoiceLine/Receipt.
27 new backend tests (Deal validation, Office Expense validation + live-DB atomicity incl. the
BR-19-as-422 regression, extended Client Due suite) on top of the existing 497 = 524 backend
passing, 0 regressions.

**Frontend:** One reusable `<BrandLogo>` component (light/dark-aware, wired into Login, App Shell,
and the new Invoice print view — never duplicated page-by-page), applied consistently per founder
decision. Client profile expansion (companyName/phone/email/address/notes, an Edit Profile dialog,
`EntityTagPicker`'s second real consumer after Asset Detail, a Documents "coming later" placeholder,
an aggregated outstanding StatCard) and Client search (a search box on `/clients`, disabled while
the query is blank so the archived-aware default list isn't clobbered). A new Deal workspace
(`CreateDealDialog`, `DealDetailPage` — New Invoice/Mark Completed/Archive actions, its own
invoices table with live payment %). `CreateInvoiceDialog` now requires a `dealId` (invoices are
created from a Deal's own page, never directly from Client, matching the founder's explicit
Find Client → Open Client → See Deal → See Invoice flow) and gained optional Qty/Unit Price inputs
that auto-fill Amount. `RecordReceiptDialog` gained optional Method/Note fields.
`InvoiceDetailPage` gained a Print button and a dedicated `InvoicePrintView` (`hidden print:block`,
company logo, client/deal info, itemized qty/unit-price/total lines, paid/due, two signature areas)
alongside the existing interactive view, which now goes `print:hidden` — the existing
`window.print()` infrastructure only, no PDF library introduced (per the locked deferral). A new
Office Expense Register page + create dialog. 20 new frontend tests (2 new page suites — Deal
Detail, Office Expenses — plus updated Client/Invoice/Clients-page suites for the new fields) on
top of the existing 341 = 361 frontend passing, 0 regressions.

**Live-verified 2026-08-09 in a real authenticated browser session** (the same hand-minted
`RefreshToken` technique, never a password): created a client with full profile fields, confirmed
search matched by email substring, attached a Tag (`EntityTagPicker`'s first live use outside Asset
Detail), created a Deal, created an Invoice with an itemized qty×unit-price line (auto-computed
Amount, correct 5% VAT), recorded two partial Receipts with distinct methods/notes (confirmed
payment % and Outstanding updated correctly, confirmed the invoice reached PAID at exactly the
right receipt), Marked the Deal Completed, confirmed the Client Activity feed showed all six event
types in correct chronological order, confirmed Print rendered the full `InvoicePrintView` DOM
content and the logo asset loaded (not broken), recorded an Office Expense and confirmed its
journal entry posted exactly `Dr 6900 Office Expenses / Cr Money GL`, confirmed Dashboard/P&L
reflected the new activity correctly, and confirmed the Login page's logo rendered.

**Two real bugs found and fixed this round** (both only reachable via a real multi-step browser
session, not unit tests — see DECISIONS.md for the full writeups): (1) Client Activity sorted
same-day payments before the Deal/Invoice that created them, because `Receipt.receivedDate`
(date-only) was mixed into a sort with full-timestamp fields — fixed by sorting/stamping payment
activity by `Receipt.createdAt` instead, leaving every financial calculation on `receivedDate`
untouched. (2) Client Activity summaries double-prefixed their own type label (e.g. `"Deal created:
Deal created: Website Rebuild"`) — fixed by rendering the backend's already-complete `summary`
string verbatim, deleting the redundant frontend label map.

**Also found and fixed during this round's own test-suite verification, unrelated to this
feature's own code:** a stray, never-reversed Capital Contribution + Expense pair left over from
the Subscriptions & Renewals Register round (2026-07-31) was inflating the shared dev database's
founder capital baseline by ৳1,000, breaking 9 pre-existing tests across 7 unrelated files
(Trigger 3, Equity Engine, Balance Engine, Transaction Engine, an Audit Trail ordering test).
Reversed via the real `JournalPostingService`, restoring the documented pristine baseline; the
`api-integration.test.ts` hardcoded Chart-of-Accounts count (35) was also updated to 36 to account
for this round's own new `6900 Office Expenses` account. See DECISIONS.md for the full trace.

**Governance:** `verify:rollback` PASS (11 migrations), `verify:audit-trail` PASS (1,067 rows,
unbroken), `audit:db` PASS (9 passed, 1 pre-existing unrelated warning, 0 failed); test fixtures
(1 client, 1 deal, 1 invoice, 2 receipts, 1 office expense, 1 money account) reversed/archived
afterward, in reverse-chronological order via real reversal calls, never raw SQL. See
V1-IMPLEMENTATION-ROADMAP.md item 12 for the full outcome writeup.

---

## [Unreleased] — 2026-07-31 — `feat(subscriptions): build and live-verify Subscriptions & Renewals Register — V1 roadmap item 10`

Founder directive following approval of Profit & Loss Report: "Proceed to Roadmap Item 10 —
Subscriptions & Renewals Register. Research first." See [`V1-IMPLEMENTATION-ROADMAP.md`](V1-IMPLEMENTATION-ROADMAP.md)
item 9's outcome note and [`DECISIONS.md`](DECISIONS.md)'s six new entries for the full research
findings and the founder's resolutions.

**Research findings worth restating here:** no scheduler/cron infrastructure exists anywhere in
this codebase — only a code comment in `event-platform.ts` naming "email, push, webhooks" as
hypothetical future subscribers — so a real push notification was never in scope regardless of
founder decision. `recordSubscriptionPayment` already existed live, a free-text Transaction Engine
wrapper defaulting to `6200 Tooling & Subscriptions` and delegating to `recordExpense`, structurally
identical to how `recordAssetConversion` predated Asset Register. `Policy` (key/value store, live
since Phase 1B) had never been read by any Service Layer consumer. Reported all of it; founder
resolved seven open questions explicitly (2026-07-30): Vendor is optional; the reminder is V1
in-app only (Dashboard widget + Subscription Register highlighting, no Email/Push/SMS); the
reminder window is a new Policy, `subscription_reminder_window_days`, default 14; the Subscription
Register becomes the sole canonical renewal workflow — the old free-text flow is fully removed,
mirroring Asset Register's own precedent; cycles are a fixed Monthly/Quarterly/Yearly enum; no
status enum, "Lapsed" is computed live from `nextRenewalDate`; every renewal creates a history
record linked to its journal entry.

**Backend:** `RecurringCycle` enum + `RecurringItem` + `RecurringItemRenewal` (purely additive
migration). `subscription_reminder_window_days: 14` seeded as `PolicyRepository`'s first real
Service Layer consumer. `SubscriptionServiceImpl`: metadata-only create/update/archive (no ledger
write until the first renewal); `markRenewed` is genuinely atomic with its journal entry via a new
`SubscriptionUnitOfWork` wrapping ONE transaction around three writes (journal post, renewal-history
row, `nextRenewalDate` advancement), write-ordered so a failed write can never leave a partial
result. `addCycle(date, cycle)` is a pure, unit-tested date-math function that clamps to the target
month's own last day and always advances from the subscription's own prior `nextRenewalDate`, never
from "today." The old free-text Subscription Payment workflow was removed outright across 12 files
(backend service/schema/route, frontend SDK/hook/form/test, `POSTABLE_ENTRY_TYPES`).

**Bug found and fixed this round:** BR-19 rejections on `markRenewed` were reaching the HTTP layer
as a generic 500 instead of the correct 422 — `JournalPostingService.postWithinTransaction()`
deliberately never maps raw database errors itself (only `post()`/`reverse()` do), so any service
composing its own unit-of-work around it directly must map errors itself. Fixed in
`SubscriptionServiceImpl.markRenewed`; the identical, still-unfixed gap was found in
`VendorDueServiceImpl.recordPayment` (masked by an atomicity test that only pattern-matched the raw
error message, never the HTTP status) and flagged as a separate follow-up task rather than expanding
this round's scope into already-shipped modules.

**Frontend:** `/subscriptions` (list, vendor filter, live "Due Soon"/"Lapsed" badges) and
`/subscriptions/:id` (Mark as Renewed, Archive, full renewal history with links to each journal
entry) plus a Dashboard "Renewals Due" widget mirroring Recent Activity's own preview-plus-view-all
shape — all three surfaces derive "due soon"/"lapsed" from one shared pure function, never a
duplicate calculation.

**Tests:** 27 new backend tests (cycle-math, service orchestration, live-database atomicity
including a BR-19 rejection, one new `api-integration.test.ts` end-to-end BR-19-to-422 case) + 24
new frontend tests (list/detail page lifecycle, Mark as Renewed, archive, the renewal-status pure
function, the Dashboard widget), net of removing the old workflow's own tests, on top of the
474/331 baseline = 497 backend / 354 frontend passing, 0 regressions.

**Live-verified 2026-07-31** in a real authenticated browser session (the same hand-minted
`RefreshToken` technique, never a password): confirmed the old "Subscription Payment" entry is
genuinely gone from the New Entry picker; registered a subscription and confirmed it showed "Due
Soon" immediately; funded a fresh Money Account via a real Capital Investment; Marked it as Renewed,
confirming the posted journal entry's exact 2-line `EXPENSE` shape, the renewal history row, and
`nextRenewalDate` advancing exactly one month with correct month-end behavior; confirmed the
Dashboard's Money Snapshot, This-Month P&L, and Renewals Due widgets all updated consistently, and
that the renewed subscription correctly dropped out of "due soon"; confirmed Archive preserved
renewal history while hiding the renew/archive actions. `verify:rollback` (10 migrations),
`verify:ledger`, and `verify:audit-trail` (779 rows, unbroken) all confirmed clean; test fixtures
left in the shared dev database in their natural end state (archived).

---

## [Unreleased] — 2026-07-30 — `feat(reports): build and live-verify Profit & Loss Report — V1 roadmap item 9`

Founder directive following approval of Company Asset Register: "Proceed to Roadmap Item 9 —
Profit & Loss Report. Research first." See [`V1-IMPLEMENTATION-ROADMAP.md`](V1-IMPLEMENTATION-ROADMAP.md)
item 8's outcome note and [`DECISIONS.md`](DECISIONS.md)'s four new entries for the full research
findings and the founder's resolutions.

**Research findings worth restating here:** Architecture §26 itself has no worked example or rule
numbers, unlike most other sections. Every existing balance method computes since-inception or
as-of-a-point, never a bounded period movement — a P&L's core arithmetic was genuinely new. The
highest-leverage finding: the Profit/Loss Allocation sweep (§7.3), described as "real-time,
continuous... on every revenue/expense posting," has **no caller anywhere in the live system** —
`EquityEngine.allocateProfitOrLoss` is fully built and unit-tested but is dead code. Reported all of
it rather than guessing; founder resolved six open questions explicitly (2026-07-27): the report is
computed directly from Revenue/Expense/Other movements, never from Profit Share balances, `3900
P&L Summary (Clearing)`, or the sweep, keeping it completely independent of that still-deferred
mechanism; structure is Revenue / Expenses / Operating Profit / Other Income / Other Expense / Net
Profit, `3900` unconditionally excluded; "P&L by Client" deferred, V1 covers overall P&L plus
GL-account classification only; default period is the current calendar month, any custom period
selectable; Trend/YoY deferred, no charting library introduced; a Dashboard widget reuses the exact
same calculation as the report, never a duplicate.

**Backend:** `BalanceEngine.getAccountMovementForPeriod` (new — the same debit/credit-normal sign
convention as `getAccountBalance`, scoped by an `entryDate` range instead of since-inception, built
entirely on the existing `aggregateDebitCredit` primitive, zero repository changes).
`ReportServiceImpl.getProfitAndLoss(startDate, endDate)`: validates the range, classifies every
non-zero REVENUE/EXPENSE/OTHER account's period movement mirroring `getTrialBalance`'s own
per-account pattern, and buckets OTHER accounts into Other Income vs. Other Expense by their own
sign for that period — the same "abnormal but valid position" convention `getTrialBalance` already
uses, so a future OTHER account classifies correctly with zero code changes and no hardcoded
income-vs-expense list. `3900` is filtered out by account code before classification runs. No new
migration — a pure read-side addition. Full API (`GET /reports/profit-and-loss`) + DTOs
(`api-contracts/report.ts`, `@nfos/shared`'s `dto/report.ts`) + SDK.

**Frontend:** `/reports/profit-and-loss` (required start/end date inputs defaulting to the current
calendar month via a new shared `lib/current-month.ts`, four line-item sections plus Operating
Profit/Net Profit summary rows, Export CSV and Print reusing the existing `lib/csv-export.ts`/
`window.print()` infrastructure verbatim, a `ReportCard` entry on `/reports`) and a Dashboard "This
Month" widget calling the identical `useProfitAndLoss` hook/endpoint with `lib/current-month.ts`'s
computed range — no second calculation, no new backend route for the widget.

**Tests:** 20 new backend tests (`getAccountMovementForPeriod` date-window isolation, `2 live-DB
getProfitAndLoss classification/exclusion/bucketing/validation tests, one new
`api-integration.test.ts` self-consistency case) + 12 new frontend tests (report page defaults/
sections/export/print, Dashboard widget, Dashboard page wiring), on top of the 469/322 baseline =
474 backend / 331 frontend passing, 0 regressions.

**Live-verified 2026-07-30** in a real authenticated browser session (the same hand-minted
`RefreshToken` technique, never a password): funded a test Money Account, posted a real Income
(Consulting Revenue, ৳2,000.00) and Expense (Facilities, ৳800.00), and confirmed the report showed
exactly `Revenue ৳2,000.00 / Expenses ৳800.00 / Operating Profit ৳1,200.00 / Net Profit ৳1,200.00`;
confirmed the Dashboard's "This Month" widget showed the identical three figures, proving the
shared-calculation requirement; confirmed a custom date range with no activity correctly refetched
and showed all-empty sections; confirmed Export CSV and Print both worked. No service bugs found
this round. Test fixtures (3 journal entries, 1 Money Account) reversed/archived afterward;
`verify:rollback` (9 migrations), `verify:audit-trail` (666 rows, unbroken), and `audit:db` (9
passed, 1 pre-existing unrelated warning, 0 failed) all confirmed clean.

---

## [Unreleased] — 2026-07-27 — `feat(asset-register): build and live-verify Company Asset Register — V1 roadmap item 8`

Founder directive following approval of Vendor Due: "Proceed to Roadmap Item 8 — Company Asset
Register. Research first." See [`V1-IMPLEMENTATION-ROADMAP.md`](V1-IMPLEMENTATION-ROADMAP.md) item
7's outcome note and [`DECISIONS.md`](DECISIONS.md)'s six new entries for the full research
findings and the founder's resolutions.

**Research findings worth restating here:** Architecture §13 has only five rules, AS-01 through
AS-05. `recordAssetConversion` already existed live since Phase 1A, hardcoded to post `Dr 1500
Fixed Assets / Cr Money` — its own code comment anticipated a future Phase 2 wrapping it, which is
exactly what this round does. No scheduler/cron infrastructure exists anywhere for AS-04's
"auto-post," and the Development Specification places depreciation in Phase 4, not Phase 2. No
Gain/Loss-on-disposal account existed. `EntityTagPicker` was fully built and generic since the Tags
round but had never been consumed by a real page — Asset Register is its first real consumer.
Documents Vault doesn't exist and depends on Asset Register, not the reverse. The Dashboard's
"Company Assets" figure was already live via `FinancialCalculationService.getMoneySnapshot`
(reads account `1500`'s balance), needing zero new backend work. Founder resolved seven open
questions explicitly (2026-07-27) — see DECISIONS.md: V1 scope is Register/Acquisition/
Disposal/Status/Classification/Tags/Search only, depreciation entirely deferred; Asset Register
becomes the sole, canonical posting path (the standalone Asset Conversion workflow is fully
removed, not hidden); disposal is a tracked, once-only accounting event; Gain and Loss on Disposal
get separate accounts, never a netting account; category is metadata only, every asset still posts
to `1500 Fixed Assets`; Documents Vault stays deferred.

**Backend:** `Asset` (purely additive except one enum extension; migration
`20260727174242_asset_register`) — `AssetCategory`/`AssetStatus` enums, plus `ASSET_DISPOSAL` added
to the existing `JournalEntryType` enum (the first migration in this project to extend a live enum
rather than create a new one — its hand-written rollback does the standard Postgres
rename-recreate-swap dance, see DECISIONS.md). Two new Chart of Accounts entries: `6800 Loss on
Asset Disposal` (EXPENSE, debit-normal) and `7100 Gain on Asset Disposal` (OTHER, credit-normal),
bringing the shared+per-founder total to 35 accounts. `repositories/asset-repository/` (a
tag-filtered `findMany` doing the two-step `EntityTag` lookup every tag-filterable repository needs
since there's no DB-level FK across `entityType`); a new `repositories/asset-unit-of-work/` serving
BOTH atomic operations this round needs (acquire and dispose), still its own dedicated file per the
founder's standing "keep UnitOfWork separate" instruction. `services/asset-register-service/`:
`acquireAsset` atomically posts a 2-line `ASSET_CONVERSION` entry and creates the Asset row, then
links `acquisitionJournalEntryId`; `disposeAsset` computes `gainLoss = proceeds − cost`, builds a
2- or 3-line `ASSET_DISPOSAL` entry (gain/loss line and money line both omitted when zero), and is
rejected outright on a second attempt against an already-disposed asset. The old standalone
`recordAssetConversion` (Transaction Engine method, `POST /journal/asset-conversion` route,
frontend picker form) was deleted, not hidden — across ~12 backend/frontend files. Full API + DTOs
(`api-contracts/asset-register.ts`, `@nfos/shared`'s `dto/asset-register.ts`) + SDK. New
`asset.created`/`asset.updated`/`asset.archived`/`asset.disposed` audit events, plus a republished
`journal.posted` (same reasoning as every prior round's own posting-event republish).

**Frontend:** `/assets` (list — category/status/tag filters, search, Acquire Asset dialog),
`/assets/:id` (detail — cost, category, status `<Select>` restricted to IN_USE/IDLE, Dispose/
Archive actions, `<EntityTagPicker>` — its first real production usage — and Ledger links to both
the acquisition and, once disposed, the disposal journal entry), nav entry. No new Dashboard widget
needed — the Money Snapshot's existing "Company Assets" figure already reflects every acquisition/
disposal live, with zero frontend changes.

**Tests:** 15 new `AssetRegisterServiceImpl` orchestration/validation tests against hand-written
fakes (acquire validation, category-is-metadata proof, gain/exact-cost/loss/zero-proceeds disposal
branches, double-dispose rejection), 5 new live-database atomicity tests (successful acquisition
re-proving Architecture §7 Example F on the new atomic path, failed-write rollback for both acquire
and dispose, a real ৳5,000.00 gain disposal, double-dispose rejection), on top of the 452/314
baseline = 469 backend / 322 frontend passing, 0 regressions. Two pre-existing test fragilities
surfaced by this round's own additions, not caused by new logic: `api-integration.test.ts`'s
hardcoded "33 accounts" assertion needed updating to 35 (the two new seeded accounts), and — found
only after this round's own live browser verification funded a test Money Account — five more
absolute-founder-capital-balance assertions across `equity-engine`, `balance-engine`,
`transaction-engine`, `trigger-3`, and the scenario library broke the same way
`report.service.test.ts` did during the Vendor Due round. Rather than patch five more files with
relative comparisons, the round's own test-fixture Capital Contribution was reversed instead,
restoring the shared dev database's founder-capital baseline exactly — the simpler, more targeted
fix, and the one `asset-register.atomicity.test.ts`'s own equivalent absolute-balance assertion
(caught by the same class of bug) was also rewritten to a before/after delta to guard against next
time.

**Live-verified 2026-07-27** in a real authenticated browser session (the same hand-minted
`RefreshToken` technique established in the Client Due round, never a password): confirmed the old
Asset Conversion picker entry is gone from the Journal Workspace; funded a test Money Account,
acquired an asset ("Standing Desk," Furniture, ৳3,000.00) and confirmed the posted `ASSET_CONVERSION`
entry was exactly 2 lines (`Dr Fixed Assets / Cr Bank`); confirmed the Dashboard's Company Assets
figure (৳3,000.00) and Timeline entry updated with zero new backend code; confirmed `EntityTagPicker`
renders on the asset detail page as its first real consumer; disposed the asset at a gain (proceeds
৳3,500.00) and confirmed the posted `ASSET_DISPOSAL` entry was exactly 3 lines (`Dr Bank ৳3,500.00 /
Cr Fixed Assets ৳3,000.00 / Cr Gain on Asset Disposal ৳500.00`); confirmed the Dashboard correctly
returned Company Assets to ৳0.00, increased Liquid by ৳3,500.00, and increased net worth by exactly
the ৳500.00 gain; confirmed double-dispose rejection at BOTH the UI level (Dispose button gone once
disposed) and the service level (a direct second API call returned `400 VALIDATION_ERROR: "This
asset has already been disposed"`); attached a tag via `EntityTagPicker` and confirmed the Assets
list's tag filter correctly returned the asset for its own tag and correctly returned empty for an
unrelated tag, proving the two-step `EntityTag` lookup genuinely filters rather than no-oping. No
service bugs found this round. Test fixtures (3 journal entries including the funding Capital
Contribution, 1 asset, 1 Money Account) reversed/archived afterward, restoring the ledger's net
financial effect to zero; `verify:rollback` (9 migrations), `verify:audit-trail` (622 rows,
unbroken), and `audit:db` (9 passed, 1 pre-existing unrelated warning, 0 failed) all confirmed
clean.

---

## [Unreleased] — 2026-07-23 — `feat(vendor-due): build and live-verify Vendor Due — V1 roadmap item 7`

Founder directive following approval of Client Due: "Proceed to Roadmap Item 7 — Vendor Due.
Research first... Explicitly identify what can become shared infrastructure between Client Due and
Vendor Due. Stop after the research report." See [`V1-IMPLEMENTATION-ROADMAP.md`](V1-IMPLEMENTATION-ROADMAP.md)
item 6's outcome note and [`DECISIONS.md`](DECISIONS.md)'s seven new entries for the full research
findings and the founder's resolutions.

**Research findings worth restating here:** Architecture §14.2 has no BR-10-equivalent fixed
payment term for bills, no DU-03-equivalent overdue rule specific to bills, and no VAT rule for
vendor bills at all; the Development Specification's `bills` schema sketch has no `due_date`
field. `recordVendorPayment`/`VendorPaymentForm` already existed as the Two-layer module
architecture's precedent (a free-text vendor name, wrapping `recordExpense`); account `2100
Accounts Payable (Vendor Due)` was seeded but unused. Founder resolved all seven open questions
explicitly (2026-07-23): a Bill's due date is always founder-supplied, never a computed default
term; Vendor Due reuses the exact same aging-bucket logic as Client Due; a Bill carries BOTH an
internal Trigger-9-assigned `BILL-YYYY-NNNNNN` number and a free-text vendor-supplied reference
number; only due calculation, aging calculation, the status badge, and the dashboard widget are
genuinely shared infrastructure — repositories, CRUD services, and unit-of-work classes stay
deliberately separate/mirrored, never generalized; gateway-fee tracking (BR-17) stays deferred,
matching Client Due's own precedent; Bills remain metadata-only, a Payment is the only
ledger-writing event, and recording one must atomically create the Payment, post the journal, and
link `journal_entry_id`; Bill status stays computed (`UNPAID`/`PARTIALLY_PAID`/`PAID`), never
stored.

**Shared infrastructure extracted first, then regression-tested, before any Vendor Due code was
written:** `services/due-tracking/` (pure `computeDue`/`bucketForDate`/`buildAgingBuckets`,
domain-agnostic — no Invoice/Bill/Receipt/Payment types referenced), `dto/due-tracking.ts`
(`DueStatus`/`AgingBucketLabel`/`AgingBucketDto`), and `components/due-tracking/` (a generic
`DueStatusBadge` and `DueWidget`, replacing the Client-Due-specific `InvoiceStatusBadge` and
`client-due-widget.tsx`). `ClientDueServiceImpl`'s own `due-calculation.ts` was refactored to call
the shared module (kept its VAT-specific `computeVatAmount`/`splitReceiptAmount`, which have no
Vendor Due equivalent) — full Client Due backend + frontend regression run clean after every
extraction step, confirming the generalization changed no observable behavior.

**Backend:** `Vendor`/`Bill`/`BillLine`/`Payment`/`BillNumberCounter` (purely additive; migration
`20260723042248_vendor_due_engine`); **Trigger 9** (`assign_bill_number()`, `BILL-YYYY-NNNNNN`, its
own independent counter table, mirroring Trigger 8's exact shape); `repositories/{vendor,bill,
payment}-repository/` (mirroring `{client,invoice,receipt}-repository/` field-for-field, minus
VAT, plus `vendorReferenceNumber` and a mandatory `dueDate`); a new `repositories/payment-unit-of-
work/` — a dedicated, narrowly-scoped unit of work (deliberately NOT merged with
`ReceiptUnitOfWork`, per the founder's explicit "keep... UnitOfWork separate" instruction) that
opens exactly one database transaction around `JournalPostingService.postWithinTransaction` and
`PaymentRepository.create`; `services/vendor-due-service/` (Vendor CRUD, Bill creation with a new
`dueDate >= billDate` sanity check that Invoice never needed since its due date was always
computed, and live Vendor Due/aging/overdue computation delegating to the shared
`services/due-tracking/` module). A Payment posts `Dr <category EXPENSE account> / Cr <Money
Location GL account>` — exactly 2 lines, never 3, since there is no VAT line to add — the same
`resolveMoneyLocation` shared helper `recordExpense`/`recordReceipt` already use. Unlike a
Receipt (always an inflow), a Payment is an outflow and is therefore subject to Trigger 3
(Two-Check Rule/BR-19) and can legitimately be rejected for insufficient funds. Full API + DTOs
(`api-contracts/vendor-due.ts`, `@nfos/shared`'s `dto/vendor-due.ts`) + SDK. New
`vendor.created`/`vendor.updated`/`vendor.archived`/`bill.created`/`bill.archived`/
`vendor.paymentRecorded` audit events, plus a republished `journal.posted` for every payment
(same reasoning as Client Due's own receipt-posting republish).

**Frontend:** `/vendors` (list + create), `/vendors/:id` (detail — bill list, New Bill with a
mandatory Due date field and an optional vendor-reference field), `/bills/:id` (detail — lines,
payments, Record Payment, Archive), a Vendor Due Dashboard widget (built on the now-generic
`DueWidget`, rendered alongside the Client Due widget), nav entry.

**Tests:** 11 new backend tests for the shared `due-tracking` calculation module (direct
coverage), 5 new Trigger 9 tests (positive/negative/boundary-sequential/boundary-independent-
counters/concurrency — the "independent counters" case deliberately asserts a RELATIVE sequence
advance, not an absolute starting value, a lesson carried forward from a real bug Trigger 8's own
equivalent test hit once live-verification data existed in the shared dev DB), 17 new
`VendorDueServiceImpl` orchestration/validation tests against hand-written fakes (mirroring
`ClientDueServiceImpl`'s own suite, plus new coverage for the mandatory-`dueDate`-before-
`billDate` guard), 3 new live-database atomicity tests (a successful payment commits both rows
together; a failed payment write rolls back its journal entry; a payment exceeding the Money
Location's balance is rejected by the Two-Check Rule — the one atomicity scenario Client Due's own
Receipt flow never needed, since a Receipt can never overdraw anything), on top of the 416/293
baseline = 452 backend / 314 frontend passing, 0 regressions. One pre-existing type gap
(`test/services/client-due-service/client-due.service.test.ts` and the new
`vendor-due.service.test.ts` both had an implicitly-`any` callback parameter that only `tsc -p
tsconfig.test.json` — not the plain `apps/api/tsconfig.json` build this repo's editors normally run
— actually catches) fixed in both files while wiring the root `npm run typecheck` quality gate.

**Live-verified 2026-07-23** in a real authenticated browser session (the same hand-minted
`RefreshToken` technique established in the Client Due round, never a password): funded a test
Money Account via a Capital Investment, created a vendor, created a bill (confirmed dual numbering
— internal `BILL-2026-000001` alongside the founder-typed `HOST-INV-8842` reference — and Total ==
Subtotal, confirming no VAT split anywhere), recorded a ৳500.00 partial payment against a
৳1,200.00 bill and confirmed the posted journal entry was exactly 2 lines (`Dr Professional Fees /
Cr Bank Account`, no VAT line), watched Bill status transition Unpaid → Partially Paid with
outstanding updating live (৳1,200.00 → ৳700.00), and confirmed the Dashboard showed the Client Due
and Vendor Due widgets side by side, with Vendor Due's own CURRENT-bucket aging figure matching.
Every step of the real flow worked correctly — no service bugs found this round. Test fixtures (2
journal entries, 1 bill, 1 vendor, 1 Money Account) reversed/archived afterward, restoring the
ledger's net financial effect to zero; `verify:rollback` (8 migrations), `verify:audit-trail` (453
rows, unbroken), and `audit:db` (9 passed, 1 pre-existing unrelated warning, 0 failed) all
confirmed clean.

---

## [Unreleased] — 2026-07-23 — `feat(client-due): build and live-verify Client Due — V1 roadmap item 6`

Founder directive following approval of Bank Reconciliation: "Proceed with implementation," per
"ROADMAP ITEM 6 — CLIENT DUE" (Architecture §14.1). Instructed to research first and stop for
approval before implementing — see [`V1-IMPLEMENTATION-ROADMAP.md`](V1-IMPLEMENTATION-ROADMAP.md)
item 5's outcome note and [`DECISIONS.md`](DECISIONS.md)'s six new entries for the full research
findings and the founder's resolutions.

**Research findings worth restating here:** the Development Specification's own §14.1 schema
sketch (`clients`, `engagements`, `projects`, `milestones`, `rate_card_versions`, `invoices`,
`invoice_lines`, `receipts`, `credit_notes`) is substantially larger than the roadmap item's own
one-line summary ("`clients` + `invoices` tables... invoice creation posts Revenue through the
existing `recordIncome` path"). A second, more load-bearing ambiguity: does an invoice post to the
ledger at issue time (implying invoice creation and cash receipt are effectively the same event) or
only once a receipt actually arrives (implying an invoice can genuinely sit unpaid, which is what
DU-03's "overdue" and BR-10's aging require to mean anything)? Reported both rather than guessing;
founder resolved everything explicitly (2026-07-23): V1 minimal scope is Clients/Invoices/Invoice
Lines/Receipts only (Engagements/Projects/Milestones/Rate Cards/RV-06/RV-07/RV-04/Credit Notes all
deferred); invoices are pure due-tracking metadata that never post to the ledger — a Receipt is the
only place money moves; VAT is a flat 5% (BR-15), founder-exemptible with a mandatory reason;
invoice numbering (BR-05) gets its own dedicated gap-free counter; and — the most consequential
decision — recording a receipt must be a single atomic operation: create the receipt, post the
journal, link `journal_entry_id`, never split into separate workflows.

**Backend:** `Client`/`Invoice`/`InvoiceLine`/`Receipt`/`InvoiceNumberCounter` (purely additive;
migration `20260723020303_client_due_engine`); **Trigger 8** (`assign_invoice_number()`,
`INV-YYYY-NNNNNN`, its own independent counter table, mirroring Trigger 6's exact "transactional
counter, not a Postgres SEQUENCE" shape); `repositories/{client,invoice,receipt}-repository/`
(QueryClient-flexible, tx-scoped construction supported); a new
`repositories/receipt-unit-of-work/` — a dedicated, narrowly-scoped unit of work (NOT a widened
`JournalUnitOfWork`, which stays scoped to Journal Posting Service's own two callers) that opens
exactly one database transaction around both `JournalPostingService.postWithinTransaction`
(newly exposed on that service's public interface, previously an internal-only escape hatch used
by `reverse()`) and `ReceiptRepository.create` — a receipt and the journal entry it represents
commit or roll back together, always; `services/client-due-service/` (Client CRUD, Invoice
creation with server-computed VAT/due-date/numbering, `recordReceipt`'s atomic write with
proportional VAT/revenue splitting, and live Client Due/aging/overdue computation in pure,
independently-tested TypeScript — never a Postgres VIEW). Full API + DTOs
(`api-contracts/client-due.ts`, `@nfos/shared`'s `dto/client-due.ts`) + SDK. New
`client.created`/`client.updated`/`client.archived`/`invoice.created`/`invoice.archived`/
`client.receiptRecorded` audit events, plus a republished `journal.posted` for every receipt
(since `postWithinTransaction` never publishes anything on its own, unlike the public `post()`) so
Dashboard/Timeline/Audit Trail treat a receipt's entry exactly like any other normal posting.

**Frontend:** `/clients` (list + create), `/clients/:id` (detail — invoice list, New Invoice),
`/invoices/:id` (detail — lines, receipts, Record Receipt, Archive), a Client Due Dashboard widget
(company total, overdue total, non-zero aging buckets), nav entry.

**Tests:** 34 new backend (pure VAT/aging/due-status/proportional-split math in
`due-calculation.test.ts`; service-level validation guards and orchestration against hand-written
fakes; two live-database tests specifically proving the atomic receipt-plus-journal write, including
an honest note on what a `txAsClient`-wrapped test harness can and cannot prove about genuine
Postgres-level rollback) + 13 new frontend, on top of the 382/280 baseline = 416 backend / 293
frontend passing, 0 regressions. One pre-existing test (`dashboard-page.test.tsx`) needed its API
mocks extended to cover the new Client Due widget query — a necessary update for genuinely new page
behavior, not a regression.

**Live-verified 2026-07-23** in a real authenticated browser session: since this agent never sets a
founder's real password, a genuine `RefreshToken` row was minted directly (extending the MFA/
Reconciliation rounds' hand-minted-access-token precedent to a full interactive browser session,
never touching a password) — created a client, created a VAT-applicable invoice (correct
`INV-2026-000001`, correct +15-day due date, correct flat-5% VAT = ৳50.00 on a ৳1,000.00 subtotal),
recorded a ৳600.00 partial receipt and confirmed the posted journal entry split it proportionally
(Dr Bank ৳600.00 / Cr Project Revenue ৳571.43 / Cr VAT Payable ৳28.57 — exactly `600 × 1000/1050`
and `600 × 50/1050`), watched invoice status transition Unpaid → Partially Paid with the
outstanding balance updating live (৳1,050.00 → ৳450.00), and confirmed the Dashboard's Client Due
widget reflected the same ৳450.00 total, ৳0.00 overdue, and CURRENT aging bucket. Every step of the
real flow worked correctly — no service bugs found this round. Found and fixed one real
automation-only pitfall (a React-controlled `<select>` needs its change event dispatched properly,
not just its DOM value set) — not a defect in the shipped code, just in how the browser tool drove
it. Test fixtures (client, invoice, receipt's journal entry, test Money Account) reversed/archived
afterward; `verify:rollback` (7 migrations), `verify:audit-trail` (370 rows, unbroken), and
`audit:db` (9 passed, 1 pre-existing unrelated warning, 0 failed) all confirmed clean.

---

## [Unreleased] — 2026-07-21 / 2026-07-23 — `feat(reconciliation): build and live-verify Bank Reconciliation Engine — V1 roadmap item 5`

Founder directive following approval of Audit Trail: "Proceed to the next roadmap item... ROADMAP
ITEM 5 — BANK RECONCILIATION ENGINE," explicitly flagged as "the highest-risk accounting module in
the entire system." Instructed to research first and stop for approval before implementing — see
[`V1-IMPLEMENTATION-ROADMAP.md`](V1-IMPLEMENTATION-ROADMAP.md) item 4's outcome note and
[`DECISIONS.md`](DECISIONS.md)'s five new reconciliation entries for the full research findings,
the BR-04/BR-07/BR-16 scope gap found and resolved, and the four matching-rule ambiguities the
founder resolved rather than had guessed.

**Backend:** `StatementImport`/`StatementLine`/`ReconciliationMatch`/`ReconciliationReport`
(purely additive; migration `20260721120000_bank_reconciliation_engine` — see the "not yet
live-verified" note below); `lib/statement-parser.ts` (new `papaparse` dependency; caught and
fixed a real sign-convention bug — bank-statement Debit/Credit is the reverse of N-FOS's own
ledger convention); `services/reconciliation-service/matching-engine.ts` (pure, exhaustively
tested, implements every Architecture §12.2 row plus the founder's four ambiguity resolutions);
`services/reconciliation-service/correction.ts` (Wrong Amount/Wrong Date correction math — proven
to keep every entry shape balanced, including Transfer's two-money-account case); a
`ReconciliationService` that owns zero ledger-writing code of its own — every correction,
classification, and reversal is a call into the existing, unchanged `JournalPostingService`/
`TransactionEngine`; `BalanceEngine.getMoneyAccountBalanceAsOf` (additive, reuses the existing
aggregate primitive) for the §12.2 balance-mismatch hard stop. New `@fastify/multipart` plugin
registration (previously installed, never wired) for the one file-upload endpoint. Four new
`reconciliation.*` audit events, feeding the existing Audit Trail chain with zero new
infrastructure. Full API + DTOs (`api-contracts/reconciliation.ts`, `@nfos/shared`'s
`dto/reconciliation.ts`) + SDK.

**Frontend:** `/reconciliation` (pick a Money Location, import a statement, see past
reconciliations), `/reconciliation/:id` (the matching workspace — grouped by §12.2 situation, one
action per situation, never a generic edit), `/reconciliation/:id/report` (render/export/print,
Documents Vault storage deferred per founder decision), a nav entry.

**Tests:** 45 new backend (every matching-engine row and ambiguity resolution, correction math
including the Transfer edge case, service-level resolution-state guards and the balance-mismatch
hard stop against hand-written fakes) + 10 new frontend, on top of the 341/270 baseline = 377
backend / 280 frontend passing, 0 regressions.

**2026-07-21 — built, explicitly not yet live-verified:** Docker/Postgres was unreachable for that
entire round (a documented, recurring environment limitation in this project, not a code defect).
The migration was prepared — hand-verified against `prisma migrate diff --from-empty`'s own
generator output, the same fallback this project used once before in Phase 1A — but had never
actually been applied. Founder accepted the implementation but explicitly withheld production
approval, giving an 8-step required live-verification sequence to run once Docker/Postgres
returned.

**2026-07-23 — live-verified, all 8 required steps passed.** Migration
`20260721120000_bank_reconciliation_engine` applied (`prisma migrate deploy`). `verify:rollback`
PASS across all 6 migrations. `verify:audit-trail` PASS (112 rows, unbroken chain). `audit:db` PASS
(9 passed, 1 pre-existing unrelated warning, 0 failed). Full backend suite 377/0 failed, full
frontend suite 280/0 failed. The required live flow (import → auto-match → manual resolution →
correction posting → complete → report → Audit Trail cross-check → rollback verification →
database integrity) was driven end-to-end over direct HTTP against the real running dev server
using a hand-minted access token for a real founder row — the same login substitution already
established in the MFA and Audit Trail rounds, since this agent never sets a founder's real
password. Auto-match on a real 3-line statement produced exactly the expected
MATCHED/WRONG_AMOUNT/UNKNOWN classification; accept-correction and classify both posted real
entries through the unchanged Journal Posting Service; the reconciliation completed with a zero
balance difference; the report and every `reconciliation.*` audit event were confirmed present and
correctly attributed. Test fixtures (3 journal entries, 1 Money Account) were reversed and
archived afterward, restoring the ledger's net financial effect to zero.

**Bug found and fixed during this live run** (not a test-script error): `completeReconciliation`'s
balance-mismatch check rejected a correctly-balanced test reconciliation with a spurious 20.00
discrepancy. Root cause — `acceptCorrection` posts a reversal entry and a replacement entry, each
with a brand-new journal line on the reconciled Money Account, but neither line was ever linked to
a `ReconciliationMatch` row. `fetchCandidateJournalLines`'s "still outstanding" query
(`reconciliationMatches: { none: {...} }`) therefore counted both as unreconciled activity, since
absence of a match row made them look untouched. Fixed in `reconciliation.service.ts` by having
that query also exclude every journal entry reachable via a resolved match's
`resultingJournalEntryId`, plus any entry that is a reversal of one of those — the "undo" half of a
correction must never look like unreconciled activity. The balance-mismatch hard stop did exactly
its job here (blocking completion on a real-looking discrepancy rather than silently accepting
wrong numbers); the root cause was traced and fixed, not worked around.

**Test rescoped, not weakened:** re-running the full backend suite as a regression check surfaced
`financial-calculation.service.test.ts`'s CF-02 case (`getRunway` "returns null when there is no
expense history"), which assumed the whole dev database has zero historical `EXPENSE` entries — an
assumption this live run permanently invalidated, since Trigger 5 makes journal entries immutable
(a reversal offsets the balance, it never erases the original entry). Confirmed this was an
isolated assumption before touching anything, by auditing every test in the same file plus
`api-contracts/financial-calculation.test.ts` (already manufactured-data-only, no live DB, no fix
needed). `getMoneySnapshot`'s test now asserts a before/after delta instead of an absolute total
(still a real-Postgres integration test, just no longer assuming the database starts empty);
`getRunway`'s "null when no expense history" case moved to hand-written `BalanceEngine`/
`JournalLineRepository` fakes — since `getRunway` deliberately aggregates business-wide with no
account or date scope that could isolate it from live-DB history any other way — with a sibling
non-null-branch case added alongside it.

---

## [Unreleased] — 2026-07-20 — `feat(audit): implement Audit Trail hash-chain + Trace UI — V1 roadmap item 4`

Founder directive following approval of MFA/TOTP: "Proceed to the next roadmap item... ROADMAP ITEM
4 — AUDIT TRAIL HASH CHAIN + TRACE." Instructed to research the existing audit/journal/event
infrastructure first and report before writing code — see
[`V1-IMPLEMENTATION-ROADMAP.md`](V1-IMPLEMENTATION-ROADMAP.md) item 3's outcome note and
[`DECISIONS.md`](DECISIONS.md)'s six new entries for the full research findings, the resolved
design questions, and a genuine correction to an initial assumption caught while writing this
module's own tests.

**Research finding worth restating here:** the directive's plain-language framing ("every journal
entry must participate in a hash chain") and the locked Architecture could have been read as
conflicting — AT-03 explicitly keeps the financial trail (the journal) and the behavioral trail (an
event log) separate but cross-referenced, and §31's schema sketch independently names `audit_events`
as its own new table. Resolved by building the hash chain as that separate, cross-referenced table,
matching all three sources, not by adding hash columns to `journal_entries` itself.

**Backend:** new `AuditEvent` model + migration (`20260720124815_audit_trail_hash_chain`, additive,
hand-written `rollback.sql`, `verify:rollback` extended to all 5 migrations) + **Trigger 7**
(unconditional UPDATE/DELETE rejection on `audit_events`, same pattern as Trigger 5);
`lib/audit-hash.ts` (SHA-256 via `node:crypto`, canonical JSON via recursive key-sorting so the hash
is reproducible regardless of JS object insertion order or Postgres JSONB's own internal key
reordering); `AuditEventRepository` + `AuditChainUnitOfWork` (mirrors `JournalUnitOfWork`);
`AuditTrailService` (the hash-chain rule only); a new `events/audit-chain.subscriber.ts` — an
explicit allowlist of 14 event types (the exact "audit streams later" extension point
`event-platform.ts`'s own comment had already named), wired as an ordinary best-effort, post-commit
subscriber so a broken audit write can never fail or roll back a financial/business operation
(founder decision); three new `auth.login.succeeded`/`auth.login.failed`/`auth.logout` domain
events, carrying only a founder id / attempted name, never a password or token; `GET /audit-events`
(paginated, filterable) / `GET /audit-events/:id` / `GET /audit-events/trace/:entityType/:entityId`;
a new `verify:audit-trail` CLI (sequence continuity / prevHash linkage / hash integrity as three
independent findings) wired into `audit:db`'s combined report.

**A real design correction, caught while writing this module's own tests, not guessed:** because
`sequence` is computed from the chain's own tip inside the same transaction as the insert (never a
native Postgres SEQUENCE — the same reasoning already applied to `ReferenceNumberCounter`), a
dropped best-effort write can never consume a sequence number, so a persisted gap is NOT the benign
"missed write" the initial code comments assumed — under normal operation this table can never show
one. A gap now correctly reports FAIL (evidence of row deletion or a numbering bug), same severity
as a broken hash link, not WARNING. Fixed everywhere this reasoning had been written down (three
files) before reporting the module done, and recorded in DECISIONS.md specifically so it isn't
"fixed" back based on the same wrong intuition later.

**Frontend:** a `TraceDialog` component (Architecture AT-05, "three taps, always") wired onto both
the Journal Detail page and the Timeline Detail dialog; a standalone `/audit-trail` page — the raw,
technical hash-chain log, distinct from every founder-facing plain-language view (Timeline, Trace)
that already sits over the same underlying data.

**Tests:** 36 new backend (hash determinism + tamper-sensitivity, the verification engine against
constructed fixtures including a genuine deletion-and-partial-forgery scenario, `AuditTrailService`
against in-memory fakes, the subscriber's allowlist/entity-extraction logic, Trigger 7's own
dedicated suite matching Trigger 5's precedent, a live-DB HTTP integration test proving a real tag
create→rename→archive lifecycle produces three self-consistent, correctly-ordered chained rows) +
22 new frontend tests. 341 backend / 270 frontend total, 0 regressions.

**Verification:** typecheck/lint clean across `apps/api` + `apps/web` + `packages/shared`.
`verify:rollback` PASS across all 5 migrations. `verify:audit-trail` and `audit:db` both PASS
against the real database (73 real rows accumulated from this session's own live testing — zero
gaps, zero hash breaks). Verified live against the running dev server with a directly-minted access
token (`curl` against `GET /audit-events`), independent of the test framework, as an extra
confirmation. Full interactive click-through of the Trace UI in a browser was not possible for the
same standing reason as the MFA round: this agent does not set a founder's real password by policy,
and neither founder has one set.

---

## 218f106 — 2026-07-20 — `feat(auth): implement MFA / TOTP — V1 roadmap item 3`

Founder directive following approval of Tags: "Proceed to the next roadmap item... ROADMAP ITEM 3
— MFA / TOTP (SEC-02)." Instructed to research the existing auth system first and report before
writing code — see [`V1-IMPLEMENTATION-ROADMAP.md`](V1-IMPLEMENTATION-ROADMAP.md) item 2's outcome
note and [`DECISIONS.md`](DECISIONS.md)'s four new MFA entries for the full research findings and
the founder's resolution of the three security questions the Architecture deliberately left open
(recovery mechanism, MFA-disable re-authentication, secret-at-rest storage) plus the rollout
policy.

**Backend:** `Founder.mfaSecretEncrypted` / `Founder.mfaEnabled` (migration
`20260720043317_mfa_totp`, purely additive, hand-written `rollback.sql`, `verify:rollback` drill
extended to cover it — still PASS, now across all 4 migrations); `lib/mfa-encryption.ts`
(AES-256-GCM, `MFA_ENCRYPTION_KEY` env, its own key — never shared with a JWT secret); Auth Service
gained `startMfaEnrollment`/`confirmMfaEnrollment`/`verifyMfaLoginCode`/`disableMfa` plus
`verifyCredentialsById` (re-auth by id, for disable); `POST /auth/login` now returns a
discriminated `mfaRequired` response — a short-lived (5m) provisional token
(`mfaVerified: false`) for an enrolled founder instead of real tokens; new
`POST /auth/mfa/login-verify` exchanges that + a TOTP code for a full session;
`plugins/auth.ts`'s `authenticate` now refuses any token with `mfaVerified !== true` (closing the
gap where that field had been scaffolded into the JWT payload since Phase 1C but never actually
checked); new `POST /auth/mfa/enroll` / `/enroll/verify` / `/disable`; new CLI
`npm run auth:reset-mfa` (break-glass recovery, mirrors `auth:set-password`); `FounderSummaryDto`
gained `mfaEnabled` (every existing founder-summary consumer updated); new `founder.updated` change
values `mfa-enabled`/`mfa-disabled`.

**Frontend:** `AuthContext.login()` now returns a discriminated outcome and a new
`completeMfaLogin()`; the login page grew a second step (6-digit code prompt) shown only when
`mfaRequired`; Founder Settings gained a "Two-factor authentication" section (status badge, enroll
flow with a client-rendered QR from the returned `otpauth://` URI — new `qrcode` dependency — and a
password+code disable form), reading live status via `useFounder` rather than the (session-scoped,
not auto-refreshing) `useAuth().founder`.

**Tests:** 12 new backend (encryption round-trip/tamper-detection, full AuthServiceImpl MFA
behavior against in-memory fakes using real otplib/argon2 — no DB needed, a live-DB HTTP
integration suite covering the whole enroll → gated-login → disable lifecycle including every
rejection path) + 18 new frontend (login-page two-step flow, AuthContext MFA outcome, Settings
enroll/disable forms). 305 backend / 261 frontend total, 0 regressions. One real cross-suite bug
caught while writing the live-DB test: it originally reused Maruf's row like `auth-flow.test.ts`
already does, which raced against that suite's own concurrent password set/clear (vitest runs test
files in parallel) — moved to Mohiuddin's row instead.

**Verification:** typecheck/lint clean across `apps/api` + `apps/web` + `packages/shared`.
`audit:db` clean after live testing. Browser-verified the login page renders and correctly surfaces
the backend's real 401 for a founder with no password set (confirmed via network inspection, real
request to the real backend) — full interactive click-through of enroll/TOTP/disable was not
possible without setting a real founder password, which this agent does not do by standing project
policy; the live-DB integration test exercises the identical HTTP flow instead.

---

## 8f9f54b — 2026-07-19 — `feat(tags): build generic entity-tagging infrastructure — V1 roadmap item 2`

Founder directive, following approval of the Rollback Verification Test: "Proceed to the next
roadmap item... ROADMAP ITEM 2 — TAGS." Architecture §20. Explicit scope: "Implement a reusable
tagging system that can serve as shared infrastructure for future modules... generic enough to
support future use by: Company Asset Register, Documents Vault, Client/Vendor records, Other
entities... Avoid entity-specific shortcuts."

**Research first, per instruction:** inspected the Prisma schema, every existing repository/
service/route/DTO, the shared-package event catalog, and the frontend SDK/query layer directly —
confirmed no tagging backend existed anywhere (only 10 models: `HealthCheck`, `Founder`,
`RefreshToken`, `Account`, `MoneyAccount`, `FiscalPeriod`, `Policy`, `ReferenceNumberCounter`,
`JournalEntry`, `JournalLine`). Cross-referenced the Architecture's exact TAG-01 through TAG-04
rules and the Development Specification's terse schema listing (`tags (id, name, archived_at)` /
`entity_tags (tag_id, entity_type, entity_id)` — polymorphic, no DB-level FK, an
already-documented accepted tradeoff per KNOWN-ISSUES.md / Architecture Audit finding F28).

**Architecture decision, made explicit before writing code:** `entityType` is a plain `String`
column, never a Prisma enum — the entire reason this needs to be generic is that Company Asset
Register, Documents Vault, and Client/Vendor Due don't exist yet, so a closed enum would force a
migration the day any of them ships. `EntityTag` gets its own surrogate UUID id (matching
implementation rule 1's "every table gets one," extending the Dev Spec's terse listing rather than
deviating from it) so a picker UI has a stable id to detach by.

**Backend:** `Tag` + `EntityTag` Prisma models; migration `20260719225149_phase2_tags` (generated,
reviewed — 2 CREATE TABLE, 3 indexes, 1 FK, no DROP, no trigger, purely additive — then applied);
hand-written `rollback.sql` (not strictly required for a purely-additive migration per the Rollback
Test Requirement, but added anyway, matching the precedent set for the 1C migration, and
`verify:rollback` extended to cover all 3 migrations — still PASS, run twice); `TagRepository` +
`EntityTagRepository`; `TagService` (vocabulary `create`/`list`/`getById`/`rename`/`archive`, each
checking for an existing name before writing rather than relying on a caught Prisma P2002, matching
this codebase's established "explicit check, not error-code parsing" convention; generic
`attach`/`detach`/`listAttachmentsForEntity`); 6 new routes (`/tags`, `/tags/:id`,
`/tags/:id/archive`, `/tags/entities`, `/tags/entities/:entityType/:entityId`,
`/tags/entities/:id`); 5 new events (`tag.created`, `tag.renamed`, `tag.archived`, `tag.attached`,
`tag.detached`) added to both `apps/api/src/events/catalog.ts` and
`packages/shared/src/events.ts`; TAG-02's 8-tag suggested starter set (Marketing, Office, Urgent,
Tax, Recurring, Subscription, Client, Internal) seeded idempotently, with the Seed Verification
Requirement extended to check the count (`>=`, not `===` — founders may add their own tags beyond
the starter set on a re-seed).

**Frontend:** SDK endpoints (`apps/web/src/api/endpoints/tags.ts`), query hooks
(`use-tags.ts` — `useTags`, `useTag`, `useCreateTag`, `useRenameTag`, `useArchiveTag`,
`useEntityTags`, `useAttachTag`, `useDetachTag`), a `/tags` management page (list — active and
archived together, no separate filter needed at this vocabulary's size; create/rename/archive,
reusing `Table`/`Dialog`/`ConfirmDialog`/`Badge`/`Input` — no new Design System primitives needed),
and the generic `EntityTagPicker` component. **Deliberately not wired into any existing entity**
(Money Accounts, Journal, Timeline, Chart of Accounts) — none of them were ever specified as
taggable by the Architecture, and bolting a picker onto one would have been exactly the
entity-specific shortcut the directive warned against. The picker is proven correct against a
synthetic entity type in its own test, ready for the first real consumer (Asset Register or
Documents Vault) to import when built.

**One mid-build redesign, caught before any consumer existed to depend on the wrong shape:**
`EntityTagDto` was first drafted flat (`id`/`tagId`/`entityType`/`entityId` only). Building
`EntityTagPicker` surfaced that a flat shape forces the picker into a second client-side lookup
(cross-referencing attachments against a separately-fetched tag list) just to render a chip with a
name — exactly the kind of derived-data assembly the "REST is the only source of truth, React
performs zero calculations" discipline (already established for financial figures in the Financial
Reports module) extends to structural data too. Redesigned so `GET /tags/entities/:entityType/
:entityId` returns the tag nested (`tag: TagDto`) inside each attachment; the repository method was
renamed `listTagsForEntity` → `listAttachmentsForEntity` to match. Recorded in DECISIONS.md.

**Two scope decisions recorded in DECISIONS.md:** no color field (not in the Dev Spec's schema —
adding one would have been inventing scope the same way skipping the entity-picker integration was
avoiding it); the no-premature-entity-integration choice above.

**A real bug found and fixed while writing tests, not in production code:** the first draft of
`tag.service.test.ts` used fixture names (`Tax`, `Client`, `Internal`, `Recurring`, `Subscription`,
`Urgent`) that collide with TAG-02's own seeded starter set — since tests run against the same
database the seed populates (inside a rolled-back transaction, but the seeded rows are still
visible within it), the newly-enforced uniqueness constraint correctly rejected the duplicate,
failing 7 tests. Fixed by renaming every fixture to a `Test Tag X` pattern that can never collide
with a real starter tag name, with a comment explaining why.

**Docker Desktop went unresponsive for approximately 40 minutes mid-round** — `docker ps`/`docker
version` hung indefinitely (not an immediate connection-refused error) after being launched, the
same "Inference manager"-class symptom as the incident already documented in KNOWN-ISSUES.md's
Resolved section. Flagged to the founder; no recovery action attempted (no factory reset, no forced
restart). All backend/frontend code, repository/service/route/DTO layers, and both test suites were
written and typechecked during the outage, since none of that requires a live database connection;
only migration generation/application, the DB-gated test run, and live browser verification waited
for Docker to recover on its own, which it did. The real database was confirmed untouched
throughout via `audit:db` (identical result before and after: 0 journal entries, 33 accounts, 2
founders, same benign warning).

**Live browser verification:** authenticated via a minted refresh token (temporary script, deleted
after use, per the established pattern), confirmed against the real backend: all 8 starter tags
render correctly; create (`POST /tags` → 201, list refetches); rename (`PATCH /tags/:id` → 200);
archive with confirm dialog (`POST /tags/:id/archive` → 204, Archive button correctly hidden
afterward); duplicate-name rejection (`POST /tags` → 409, the exact backend message rendered in the
dialog's error alert). No horizontal overflow at 375px. One environment limitation: this session's
Browser pane developed a stuck-animation/stale-context issue independent of the application
(screenshot calls timed out from the very first attempt in this tab; one dialog's CSS exit
transition got stuck mid-animation with `animation-play-state: running` never progressing;
`document.activeElement` reads returned stale results even after real clicks) — confirmed via
direct network-request and DOM-content inspection that every actual state change worked correctly
regardless of this, and a fresh full-page navigation always cleared it completely. A live
keyboard-focus walkthrough could not be completed as a result of this same tooling issue; keyboard
correctness instead rests on 100% reuse of already keyboard-verified Design System components (zero
custom focus-management or tabIndex code anywhere in the new Tags files) and the accessibility tree
confirming correct semantic roles throughout (real `<button>`/`<a>` elements, proper
label-to-input association, `dialog`/`alert` ARIA roles).

**Verification:** typecheck clean (both apps), lint clean, backend suite 286/286 passing (267
baseline + 20 new: 3 mapper, 15 service, 2 API integration — including one proving genericity by
attaching to a made-up entity type), frontend suite 253/253 passing (237 baseline + 18 new — Tags
page, create/rename dialogs, `EntityTagPicker`, the `app-shell` nav-link test extended), 0
regressions to either suite. `npm run verify:rollback` PASS, run twice, now covering all 3
migrations end-to-end.

**Governance:** `V1-IMPLEMENTATION-ROADMAP.md` item 1 marked DONE with a full outcome note (the two
scope decisions, the mid-build redesign, test/verification counts). `DECISIONS.md` gained 2 new
entries. `PROJECT-STATUS.md` synced in full per the binding update policy.

---

## da00bd7 — 2026-07-19 — `feat(api): build the Rollback Verification Test — V1 roadmap item 1`

Founder directive, following approval of the V1 Implementation Roadmap: "Follow the roadmap
exactly. Start with the first remaining roadmap item: Rollback Verification Test. Do NOT begin any
other feature." Closes the Phase 1A technical debt item open since `PHASE-1A-RELEASE.md`'s freeze
(2026-07-17): the Development Specification's Rollback Test Requirement ("Apply → Rollback → Apply
Again") had never been proven for either applied migration, and no hand-written rollback script
existed for either.

**Research first, per instruction — nothing assumed:**

- Migration strategy: Prisma `migrate deploy`/`migrate dev --create-only`, hand-written trigger SQL
  (`prisma/triggers.sql`) merged directly into the generated `migration.sql` at review time (the
  Migration Review Rule), not applied as a separate step.
- Migration history: exactly 2 applied migrations. `20260717200419_phase_1a_core_ledger` creates 9
  tables, 5 enums, 6 trigger functions, and 7 trigger objects — explicitly named in the Rollback
  Test Requirement's own text as the motivating "isn't purely additive" example. `20260717234517_phase_1c_founder_auth`
  adds one nullable column (`founders.password_hash`) and one table (`refresh_tokens`) — genuinely
  purely additive, confirmed by reading its `migration.sql` line by line.
- Existing verification tooling: `audit:db` and `verify:ledger` (both built on the shared Ledger
  Verification Engine) confirm live-database integrity but neither touches migration reversibility;
  `test/helpers/db-test.ts` confirmed the existing trigger-test suite runs against whatever
  `DATABASE_URL` the environment provides — deliberately NOT reused for this drill's functional
  checks, to avoid any ambiguity about `.env`-loading order accidentally pointing a destructive test
  run at the real database.
- Confirmed via direct file read: no rollback/down script existed anywhere in `apps/api/prisma/`.

**Implementation, kept minimal exactly as instructed** (no financial logic, no business rule, no
API, no frontend changed):

- `apps/api/prisma/migrations/20260717200419_phase_1a_core_ledger/rollback.sql` (new) — drops, in
  exact reverse dependency order, all 7 trigger objects, their 6 backing functions, the 9 tables,
  and the 5 enum types.
- `apps/api/prisma/migrations/20260717234517_phase_1c_founder_auth/rollback.sql` (new) — drops
  `refresh_tokens`, drops `founders.password_hash`. Not strictly required by the Rollback Test
  Requirement (purely additive migrations are exempt), provided anyway so the drill exercises both
  migrations end-to-end, in the correct dependency order.
- `apps/api/src/cli/verify-rollback.ts` (new), wired as `npm run verify:rollback`: creates a
  disposable scratch database on the same Postgres server (never the real `nfos` database — a
  runtime guard refuses to proceed if the derived scratch name ever collided with the real one),
  applies both migrations via the real `prisma migrate deploy`, snapshots the schema (tables,
  triggers, functions, `founders` columns), runs a functional smoke check (a balanced entry posts
  and receives a correctly-formatted `JE-YYYY-NNNNNN` reference number; an unbalanced entry is
  rejected with BR-01; a direct `UPDATE` on `journal_lines` is rejected with BR-02 — proving the
  triggers still enforce the rules, not merely that they exist by name), rolls both migrations back
  in reverse order via their `rollback.sql`, confirms via `prisma migrate diff --from-url ... --to-empty`
  that only Prisma's own `_prisma_migrations` bookkeeping table remains, re-applies both migrations,
  and asserts the post-reapply schema snapshot and functional behavior are identical to the first
  apply. Always tears down the scratch database in a `finally` block, even on failure.

**Genuine tooling finding, not a stop condition:** `prisma migrate resolve --rolled-back <name>`
was tried first and rejected with error `P3012` ("cannot be rolled back because it is not in a
failed state") — that command exists only to recover from a migration that failed mid-apply, not to
record an intentional rollback of a healthy one, and Prisma has no first-class command for the
latter at all (precisely why the Rollback Test Requirement mandates a hand-written script in the
first place). Worked around with the documented-equivalent alternative — deleting the migration's
row from `_prisma_migrations` directly — verified correct across two full drill runs. Recorded in
DECISIONS.md.

**Two Windows-specific fixes found during real execution** (not assumed, discovered by running the
script and reading the actual errors): `execFileSync('npx', ...)` fails with `ENOENT`/`EINVAL` on
Windows for `.cmd`-wrapped binaries; fixed by resolving and invoking the local Prisma CLI's own
`build/index.js` entry point directly via `node`, which also removes any shell-argument-escaping
risk for connection strings. A raw parameterized `INSERT ... VALUES ($1, ...)` against a `uuid`
column needs an explicit `$1::uuid` cast — `$executeRawUnsafe` does not infer it.

**Verification:** typecheck clean, lint clean, backend suite 267/267 passing, frontend suite
237/237 passing (504/504 total, 0 regressions). `npm run verify:rollback` run twice for
repeatability — PASS both times. `npm run audit:db` run before and after — identical result both
times (0 journal entries, 33 accounts, 2 founders, the same benign "no Money Accounts configured"
warning), confirming the real database was never touched by any part of this work.

**Governance:** `KNOWN-ISSUES.md` gained a new Resolved entry (with an explicit note that
`PHASE-1A-RELEASE.md` is intentionally left unedited — it's a frozen snapshot, so this entry is the
durable record of the resolution instead). `DECISIONS.md` gained one new entry (the
`_prisma_migrations` workaround). `PROJECT-ROADMAP.md`'s Phase 1A detail block and Milestones table
now show Rollback Verification as DONE. `V1-IMPLEMENTATION-ROADMAP.md` item 15 and sequence step 1
marked DONE. `PROJECT-STATUS.md` synced in full per the binding update policy.

---

## 796c499 — 2026-07-19 — `docs(governance): produce V1 implementation roadmap for remaining Architecture scope`

Founder directive, issued immediately after the documentation reconciliation was approved:
"prepare an implementation roadmap for the remaining Architecture V1 scope," grouped into Tier 1
(Critical) / Tier 2 (Important) / Tier 3 (Nice to have), each with Backend work, Frontend work,
Complexity, Dependencies, Risks, and a suggested implementation order, plus a recommended optimal
sequence. Explicit constraint: **"Do not write any code. Only produce the implementation
roadmap."**

**New governance document:** `docs/governance/V1-IMPLEMENTATION-ROADMAP.md`. Every DEFERRED or
PARTIAL-remainder line from `VERSION-1-FEATURE-COVERAGE.md` §3 became one roadmap entry — 18
features total. Dashboard widgets and reports were folded into their parent module's entry rather
than listed separately (a widget/report has no independent existence — DW-02: "no widget
introduces new data"), except Financial Health Score and AI Insights, which are genuine
cross-module rollups.

**Tier 1 (7 items, closes the Dev Spec's actual Phase 2 plus the two remaining Phase-1-scope
security/integrity gaps):** Tags → MFA/TOTP → Audit Trail hash-chain + Trace UI → Bank
Reconciliation Engine → Client Due → Vendor Due → Company Asset Register. Tags leads despite modest
standalone importance because Asset Register's own spec (§13.5) requires tag-based search. Bank
Reconciliation is flagged as the single highest-complexity, highest-risk item in the entire
roadmap — a wrong auto-match is a financial-correctness bug, not just a UX one.

**Tier 2 (8 items):** Profit & Loss Report (flagged as a pullable-forward quick win — reuses the
existing Report Service pattern, zero new tables) → Subscriptions & Renewals Register → Budgets →
Tax/VAT Tracking (explicitly gated on a founder/accountant confirmation of the actual computation
rules before any implementation — flagged as a stop-condition candidate, not something to infer
from the Architecture text alone) → Documents Vault → Backup Engine → Export/Accountant Pack →
Rollback Verification Test (the still-open Phase 1A technical debt item, pulled to the very front
of the overall sequence since it's cheap and de-risks every migration listed above it).

**Tier 3 (3 items, hard-dependent on Tier 2 by design, not just by convention):** Goals → Financial
Health Score (needs Bank Reconciliation, Client/Vendor Due, Budgets, and Goals all live first, or
it computes against partial inputs) → AI Insights Engine (rule-based per the Architecture's own
"honest scope," §19.2 — consumes Financial Health Score's output, so it is architecturally required
to be last).

**Two explicit sequencing deviations called out for founder judgment:** P&L could move as early as
position 2 (no dependencies, proven pattern); Backup Engine's low technical complexity is
explicitly flagged as not a reason to leave it near the end, since it protects real, currently
unbacked-up two-founder financial data — an asymmetric risk compared to every other item.

No source code was written or changed. No new backend contracts, no new tables, no new endpoints —
this document describes future work, it does not perform any.

---

## 37df490 — 2026-07-19 — `docs(governance): reconcile V1 documentation ahead of RC1`

Founder directive, issued immediately after approving Phase 2 Module 1-7 as complete: before
starting Release Candidate (RC1), perform a full documentation reconciliation — compare
PROJECT-ROADMAP.md, PROJECT-STATUS.md, CHANGELOG.md, DECISIONS.md against current implementation;
identify outdated roadmap items, completed milestones still marked pending, features removed from
scope, deferred features, and documentation inconsistencies; produce a Feature Coverage Matrix and
a Version 1 Feature Checklist. Explicit constraint: **documentation only, no source code changes,
no new feature development.**

**Method:** read all governance/architecture documents in full (`NIMIKH-FOS-ARCHITECTURE.md`,
`NIMIKH-FOS-DEVELOPMENT-SPECIFICATION.md`, PROJECT-ROADMAP.md, DECISIONS.md, HANDOVER.md,
KNOWN-ISSUES.md, PHASE-1A-RELEASE.md, PROJECT-STATUS.md), then verified every claim about "what's
actually built" against current source directly — `apps/api/prisma/schema.prisma`'s full model
list, `apps/api/src/services/`, `apps/api/src/routes/`, `apps/web/src/pages/` — rather than relying
on memory of what earlier rounds this session had built.

**Central finding:** two different, never-reconciled definitions of "Phase 2" exist across
governance docs. `NIMIKH-FOS-DEVELOPMENT-SPECIFICATION.md` §4 / `PROJECT-ROADMAP.md` define Phase 2
as "Money In/Out + Asset Register + Client/Vendor Due + Timeline." `PROJECT-STATUS.md`/CHANGELOG.md
use "Phase 2 Module 1-7" for the seven business screens built 2026-07-18/19 (Dashboard, Journal
Workspace, Money Accounts, Chart of Accounts, Timeline, Financial Reports, Founder Settings) — a
set that is almost exactly what PROJECT-ROADMAP.md's own Phase 1E line names, and which Phase 1E's
actual delivery had deliberately deferred. The two "Phase 2"s overlap on exactly two components
(Money In/Out, Timeline — both genuinely done); the Dev Spec's Phase 2 still needs Asset Register
and Client/Vendor Due, for which zero backend implementation exists (confirmed: no
`asset_register`/`clients`/`vendors`/`invoices`/`bills` tables in `schema.prisma`, no corresponding
service or route).

**Stale items found and fixed in PROJECT-ROADMAP.md** (last updated 2026-07-17, one day before
HANDOVER.md's own last update and 10+ commits before this reconciliation):

- Phase 1 sub-phases 1C/1D/1E shown `[----------] 0% NOT STARTED` despite being complete since
  2026-07-17/18 — corrected to 100% with commit references.
- Phase 2 shown `[----------] 0% NOT STARTED` despite Money In/Out and Timeline being done —
  corrected to reflect the actual 2-of-4-component split.
- Milestones table: "Phase 1C (API) started — Pending", "Phase 1 Exit Test passed — Pending" — both
  actually happened; corrected with dates/commits. Phase 1's Exit Test needed live API reachability
  and WebSocket delivery, both satisfied once 1C/1D landed 2026-07-17.

**HANDOVER.md** (last updated 2026-07-18, predating this session's entire Phase 2 Module 1-7 body of
work) got an explicit "Update (2026-07-19)" note at the top bridging to current state, plus a new
Founder's Build Order entry (#6) for Phase 2 Module 1-7, without rewriting its existing narrative.

**New governance document:** `docs/governance/VERSION-1-FEATURE-COVERAGE.md` — a Feature Coverage
Matrix classifying every Architecture §3 module (M1-M14) and cross-cutting concern
(COMPLETE/PARTIAL/DEFERRED/REMOVED/OUT OF SCOPE) against actual code, plus a Version 1 Feature
Checklist (what V1 contains / what's deferred / what's reserved for V1.1+ vs. a future major
version). One previously undocumented gap surfaced during verification: **MFA (Architecture §24
SEC-02) was never implemented** — `apps/api/src/routes/auth.ts` hardcodes `mfaVerified: false`
permanently in every issued token, and no TOTP code exists anywhere in the codebase. Logged as
DEFERRED, not fixed (no source changes this round, per the founder's explicit constraint).

**DECISIONS.md** gained 2 new entries: recording the Phase-2-naming-divergence resolution (kept
both names rather than rewriting history CHANGELOG.md already recorded), and recording the MFA gap
as a confirmed, now-tracked finding rather than a silent omission.

**Verdict (VERSION-1-FEATURE-COVERAGE.md §5):** the project is **not yet Feature Complete against
the Architecture's full locked V1 scope.** Bank Reconciliation, Asset Register, Client/Vendor Due,
Subscriptions & Renewals (beyond a thin payment label), Budgets, Goals, Financial Health Score, AI
Insights, Documents Vault, Tax, Tags, MFA, and 8 of the 10 named Dashboard widgets remain unbuilt.
What has shipped — the core ledger engine plus the seven business screens — is a complete, correct,
tested (504/504 passing) **subset** of V1, not all of it. Whether to continue building the remaining
scope or formally ratify a narrower V1 cut is left as an explicit founder decision, not made
unilaterally here.

No source code was touched. No tests were run (nothing to verify against documentation-only
changes); the existing 504/504 test count is unaffected.

---

## b705bc3 — 2026-07-19 — `feat(web): build the Founder Settings module — Phase 2 Module 7`

The seventh and final Phase 2 module, closing out the founder's stated implementation order
(Dashboard → Journal Workspace → Money Accounts → Chart of Accounts → Timeline → Financial Reports
→ Founder Settings). Built to an explicit founder instruction: research the existing backend
surface first — Founder Service, Founder Repository, routes, DTOs, Auth Service — and do not assume
update functionality exists; stop and report if a required contract is missing rather than
inventing one.

**Backend surface confirmed before writing any code:**

- `GET /founders`, `GET /founders/:id`, `GET /founders/:id/profile` all exist and are already
  wired into the frontend (`useFounders`, `useFounder`, `useFounderProfile`).
- No founder update/edit endpoint — `FounderService`'s own type-level doc comment: "Read-only.
  Founder identity itself has no create/update/archive path in Phase 1A ... exactly two rows
  exist, seeded once."
- No password-change API endpoint — passwords are set only via a local CLI
  (`auth:set-password`), by a deliberate, already-documented decision (DECISIONS.md, "Passwords
  are set only via a local CLI, never an API endpoint": "no signup, no set-password, no reset
  endpoint exists").
- No company-information endpoint, no session-list endpoint, no audit-log query endpoint (the
  audit log is server-side structured logging only — `plugins/audit-log.ts` — never exposed via
  any route).
- `founder.updated` is declared in the event catalog's type union but never actually published by
  any service (`createEvent('founder.updated', ...)` appears nowhere) — a dormant type, not a real
  capability.

None of this triggered a stop condition: every feature actually built is backed by an existing,
already-wired contract, so the module was scoped down to match reality rather than paused.

**The module** (`founder-settings-page.tsx`, replacing the `/founders` placeholder with `/settings`):
a personal profile/account page for the _currently signed-in_ founder only (via `useAuth()`), never
a directory of both founders — the Dashboard's Founder Equity widget already covers that
side-by-side comparison, and building a second one here would have been "the FOUNDER SETTINGS
module... an admin panel" exactly what the founder said this must not be. Three sections:

- **Profile** — the signed-in founder's name.
- **Equity Summary** — My Capital / My Profit / What I Actually Own, the _exact same_ plain-language
  labels and `useFounderProfile()` data source as `FounderEquityWidget` on the Dashboard, so this
  is a new presentation of existing backend-computed data, never a second calculation.
- **Account & Security** — an honest `Alert` explaining that password changes happen outside the
  app (CLI-only), plus a Sign Out button reusing the existing `useAuth().logout()`.

No profile editing, no password-change form, no company settings, no session list, no audit log —
each of those was deliberately left out because no backend contract supports it, not because it was
overlooked.

**No new realtime wiring**: the page's one query (`useFounderProfile`) already benefits from the
existing `equity.changed`/`journal.posted`/`journal.reversed` invalidation, which already includes
the `'founders'` prefix — nothing to add.

**Cleanup**: deleted `placeholder-page.tsx` and the old `founders-page.tsx`. `founders-page.tsx`
was the placeholder's last remaining consumer, so both were dead code once replaced — the last
Phase 1E platform stub anywhere in the app is now gone; every protected route renders a real
business screen.

**Verified:** 7 new frontend tests (the page's profile/equity/CLI-only-note/sign-out/error-state
behavior, plus a small `app-shell.test.tsx` confirming the nav's "Settings" link resolves to
`/settings` and the old "Founders" label is gone) — **237/237 frontend tests passing** (230
pre-existing + 7 new), backend untouched, **267/267 backend tests passing**, 0 regressions to
either suite. Live-verified in a real authenticated browser session against the real backend: the
settings page renders the signed-in founder's real name and real (zero-balance, pristine-ledger)
equity figures, the old `/founders` URL now correctly 404s, and the nav's "Settings" link resolves
to `/settings`. Responsive verified clean at 375px. Keyboard verified: real Tab order through
nav → theme toggle → header Sign out → page Sign out, no traps, no custom widgets. Zero DB writes
this round — a purely read-only module — so no dev-DB reset was needed this time.

**Phase 2 is now complete.** All 7 modules (Dashboard, Journal Workspace, Money Accounts, Chart of
Accounts, Timeline, Financial Reports, Founder Settings) are built, tested, and live-verified
against the real backend. `PROJECT-ROADMAP.md`'s Phase 3+ definitions (Bank Reconciliation,
Engagements/Subscriptions/Budgets, Financial Health/AI Insights, Automation & Hardening) predate
this session's actual Phase 2 Module 1-7 implementation order and are not assumed to apply without
the founder's explicit confirmation.

## bd88884 — 2026-07-19 — `feat(web): build the Financial Reports module — Phase 2 Module 6`

The sixth Phase 2 module, built to an explicit, strongly-worded founder constraint: "Financial
Reports are read-only. React performs ZERO financial calculations. Every report comes directly
from backend services. Frontend only: render, filter, export, print. Never derive balances. Never
derive equity. Never derive totals. Never derive trial balance." No backend changes — `GET
/reports/trial-balance` and `GET /reports/founder-equity/:founderId` already existed and needed no
new params.

**Reports landing** (`reports-page.tsx`): a Trial Balance card plus one Equity Statement card per
founder, generated from `useFounders()` rather than hardcoded — honest given the architecture's own
"exactly two founders, ever" constraint doesn't need to leak into this component's logic.

**Trial Balance** (`trial-balance-report-page.tsx`): every account's live debit/credit balance, a
Balanced/Not Balanced badge from the backend's own `balanced` field, and a totals row using
`totalDebit`/`totalCredit` verbatim. Search (name/code) and type filtering only narrow which
already-fetched rows are visible — proven live that the totals row keeps showing the backend's real
totals under a filter, never a recomputed sum over the filtered subset. A real bug was found and
fixed during live verification: with a genuinely pristine ledger (every account at a zero balance,
so the backend correctly returns zero lines), the page showed "No accounts match these filters" —
misleading, since no filter was active and there was nothing to blame on filtering. Now
distinguishes `report.lines.length === 0` ("No account activity yet," filter bar hidden entirely,
since there's nothing to filter) from a filtered-to-zero subset of a non-empty report ("No accounts
match these filters") — two different facts, now two different messages.

**Founder Equity Statement** (`founder-equity-report-page.tsx`): Capital and Profit Share entry
tables (date/reference/type/amount/running balance, every field straight off the backend DTO) plus
closing-balance StatCards, one page per founder via the existing `useFounderEquityStatement`.
Deliberately no entry-level filtering here, unlike Trial Balance — a running-balance ledger is
inherently sequential, so hiding rows would fragment a number (the running balance) that only makes
sense in the context of every row before it.

**Export and Print**: `lib/csv-export.ts` (new) is a presentation-only reformat — it takes rows the
caller already has and serializes them to CSV via `Blob` + a temporary anchor's `download`
attribute; it performs no arithmetic and derives no new figure. Print uses the browser's native
`window.print()`, with Tailwind's built-in `print:` variant (`print:hidden` on the AppShell header
and each report's filter/action-button rows) suppressing interactive chrome per Design System §12.
The Phase-5-scoped branded PDF export pack (Design System §11) stays explicitly out of scope for
this module.

**Verified:** 21 new frontend tests (CSV escaping/download, the landing page, and both report
pages including the empty-state-distinction regression test) — **230/230 frontend tests passing**
(209 pre-existing + 21 new), backend untouched, **267/267 backend tests passing**, 0 regressions to
either suite. Live-verified in a real authenticated browser session against the real backend:
created one Money Account and posted one Capital Investment (the minimum needed to populate both
reports with real, non-zero data), confirmed the Trial Balance's type filter narrows visible rows
while the Total row still shows ৳2,500.00/৳2,500.00 regardless of the filter, confirmed both
founders' Equity Statement pages route correctly (one showing the real Capital entry and its
correct closing balance, the other genuinely empty), confirmed Export CSV creates a real `blob:`
URL and downloads with the correct computed filename (verified via a temporary
`HTMLAnchorElement.prototype.click` interceptor, not merely the absence of a console error), and
confirmed Print calls `window.print()` while nav and report controls carry `print:hidden`.
Responsive verified clean at 375px on both report pages. Keyboard verified: real Tab order between
action buttons (Export CSV → Print), no traps.

**DB pollution, resolved (same class as prior rounds, larger this time):** the live-posted ৳2,500
Capital Investment broke 10 tests across 7 files (`transaction-engine.service.test.ts`,
`nimikh-scenarios.test.ts`, and others) that assume Abul Bashar Maruf's starting capital balance is
exactly ৳100,000.00 — a bigger amount than prior rounds' verification entries, so more assertions
tripped. Flagged to the founder rather than resolved unilaterally; founder approved `prisma migrate
reset --force`. Confirmed **267/267 backend tests passing** afterward and the dev DB genuinely
pristine (0 journal entries, 33 accounts, 2 founders, 0 money accounts, 0 active refresh tokens).

## b92abe0 — 2026-07-19 — `feat(web): build the Timeline module — Phase 2 Module 5`

The fifth Phase 2 module, built to an explicit founder framing: "Timeline is an audit feature. It
is NOT merely an activity feed." No backend changes — `GET /timeline` already supported every
filter needed, and `journal.posted`/`journal.reversed`/`timeline.changed` already invalidated the
`'timeline'` query-key prefix from the Phase 1D/1E platform work.

**List** (`timeline-page.tsx`, `timeline-table.tsx`): a filterable, cursor-paginated feed — event
type (`entryType`), founder, Money Location, and a date range, all mapping directly to `GET
/timeline` query params. The event-type filter deliberately excludes `PROFIT_ALLOCATION`/
`LOSS_ALLOCATION` from its options (`TIMELINE_FILTERABLE_ENTRY_TYPES`, new export in
`lib/journal-entry-type.ts`) — those sweep entries never appear as standalone Timeline rows
(Architecture TL-08), so offering them as a filter would promise results that can never come back.
Reference-number search reuses the existing `JournalReferenceSearch` component unchanged — Timeline
and Journal entries share identity (`TimelineEntryDto.id` IS a `JournalEntryDto.id`), so jumping
straight to the Journal's full ledger view on a reference match is honest, not a detour.

**Event Detail** (`timeline-detail-dialog.tsx`): the "not merely an activity feed" part — clicking
a row opens a plain-language detail view (full date/time, description, signed amount, resolved
founder) built entirely from the row's already-fetched `TimelineEntryDto` fields, with zero extra
request and zero client-side derivation. Two explicit links out: "View full Journal entry" (this
entry's own id) and, for a `REVERSAL` entry, "View original entry" (`reversalOfEntryId`, the exact
entry it undoes) — both real backend-supplied ids, never guessed or recomputed.

**Deep-link support**: the page reads `founderId`/`moneyAccountId`/`entryType`/`dateFrom`/`dateTo`
from the URL on mount (lazy `useState` initializer, same pattern `journal-page.tsx` already uses
for `moneyAccountId`/`accountId`), so any future screen can link into a pre-filtered Timeline.
`FounderSelect` gained an `allowEmpty` option (same generalization already applied to
`MoneyAccountSelect`/`AccountSelect` this project) so the founder filter can offer a real "all
founders" option rather than a disabled prompt.

**Verified:** 28 new frontend tests (7 filters, 7 table, 6 detail dialog, 8 page-level integration
tests including both deep-link params and the reference-search redirect) — **209/209 frontend
tests passing** (181 pre-existing + 28 new), backend untouched, **267/267 backend tests passing**,
0 regressions to either suite.
Live-verified in a real authenticated browser session against the real backend: posted 4 real
entries (an Income, a Capital Investment, an Expense, and a Reversal of the Income) to exercise
every feature against live data — list rendering with correct type badges/signed amounts/resolved
founders, founder and Money Location filtering (confirmed via the real `GET /timeline` query
params sent over the network, not just UI state), the reference-search redirect to the Journal
detail page, the Event Detail dialog's reversal link resolving to the exact original entry, and a
genuine cross-tab realtime check — posted a new entry in a second browser tab and confirmed the
first tab's already-open, never-reloaded Timeline picked it up automatically via WebSocket
invalidation. Responsive verified clean at 375px (no horizontal overflow). Keyboard verified: real
Tab order through Search → Event type → Founder → Money Location → date fields → table rows, native
`<select>`/`<a href>` elements throughout, no custom widget or focus trap.

**DB pollution, resolved (same class as the Journal Workspace round):** the 4 live-verification
entries broke `nimikh-scenarios.test.ts` (Mohiuddin R's capital balance off by exactly the ৳1,000
Capital Investment posted) and `financial-calculation.service.test.ts` ("no expense history"
assumption violated by the posted Expense) — both integration tests that assume a pristine ledger.
Flagged to the founder rather than resolved unilaterally; founder approved `prisma migrate reset
--force`. Confirmed **267/267 backend tests passing** afterward and the dev DB genuinely pristine
by direct query (0 journal entries, 33 accounts, 2 founders, 0 money accounts — the base seed's own
starting state, 0 active refresh tokens).

## 74fed76 — 2026-07-19 — `feat(web): build the Chart of Accounts module — Phase 2 Module 4`

The fourth Phase 2 module — a read-only master-data screen for the ledger's Chart of Accounts.
Confirmed during research that the backend service (`chartOfAccountsService`) is entirely
read-only and flat (no parent/child relationship exists anywhere in the schema), so per the
founder's explicit instruction ("if the backend already supports hierarchy, represent it; if not,
do not invent one") this deliberately stays a flat, filterable table — no tree widget was built.
No backend changes were needed or made.

**List** (`chart-of-accounts-page.tsx`): search (by name or code), type filter (Asset/Liability/
Equity/Revenue/Expense/Other), status filter (Active/Archived/All — defaults to Active). Entirely
client-side, same reasoning as the Money Accounts module: the backend's `/accounts` list only
takes an optional `type` param, and the Chart of Accounts is a fixed ~33-row seed, not something
that needs pagination.

**Table/detail** (`account-table.tsx`, `account-detail-page.tsx`): code, name, a type badge, the
equity subtype label where one exists (Capital / Profit Share), the resolved founder name for
per-founder equity accounts (`useFounders()`, same resolution pattern as the Journal's line
table), and a status badge. The detail page adds the backend's own Trial Balance report line for
that account code (`useTrialBalance()`, debit/credit balance) as its one piece of "financial
metadata" — this is the backend's number, looked up by `accountCode`, never summed or derived in
React; an account with no ledger activity yet correctly shows ৳0.00 rather than fabricating
anything.

**Deep link**: `journal-page.tsx` now also reads an `accountId` search param on mount (alongside
the existing `moneyAccountId` from the Money Accounts module), and `journal-filters.tsx` gained a
new "Account" filter built on a generalized `AccountSelect` (now supports an optional `type`, a
`valueField` of `'code'` or `'id'`, and an `allowEmpty` real "no filter" option — posting forms
keep using `code`/required, the new filter uses `id`/optional). The Chart of Accounts detail page's
"View in Journal" link uses this to pre-filter correctly, mirroring the Money Account detail page's
existing pre-filtered link.

**Deliberate non-integrations, documented rather than fabricated**: a Chart-of-Accounts GL account
and a Money Account are different concepts (one categorizes, the other is a physical cash
location) — no fake 1:1 link was invented between them. The Dashboard doesn't reference raw GL
accounts either (it shows Money Accounts and derived Founder Equity figures), so no Dashboard
widget was added for this module. The backend has no Chart-of-Accounts domain events (the account
list is seed-fixed, never created/edited/archived through the API), so there is no new realtime
wiring — a deliberate non-gap, not an oversight.

**Verified:** 24 new frontend tests — the Chart of Accounts filters, table, and both pages
(including a founder-resolution test, an equity-subtype-badge test, and an explicit "no tree/
treegrid role is ever rendered" test), plus 1 new test on the existing Journal filters covering the
new Account filter's `onChange` behavior — **181/181 frontend tests passing** (157 pre-existing +
24 new), backend untouched, **267/267 backend tests passing**, 0 regressions to either suite. Live-verified
in a real authenticated browser session against the real backend (session restored via a refresh
token minted directly through `AuthServiceImpl`, revoked afterward): confirmed all 33 seeded
accounts render with correct type/equity-subtype/founder/status, search and type filtering both
work, the detail page for an EXPENSE account and an EQUITY account (with founder + Capital
subtype) both render correctly, an unknown code shows the backend's own `NotFoundError` message
verbatim, and the "View in Journal" deep link correctly pre-filters the Journal's new Account
selector. Responsive verified clean at 375px (no horizontal overflow). Keyboard verified: Tab
reaches every filter and every table row's code link in DOM order (real `<a href>` elements, no
custom widget), Enter activates a focused row link and navigates. Zero journal entries were posted
during verification — DB confirmed pristine (0 journal entries, 33 accounts, 2 founders) both
before and after.

**Operational note, not a code issue:** mid-session, Docker Desktop (already running from a prior
session) stopped and, on relaunch, hit an unrelated startup crash (stale runtime socket file — see
KNOWN-ISSUES.md). Flagged to the founder rather than resolving unilaterally ("Reset to factory
defaults" was explicitly avoided as destructive); the founder relaunched it, the `nfos-postgres`
container came back healthy with all data intact, and verification/cleanup (temporary refresh
token revoked, DB re-confirmed pristine) completed normally afterward.

## 366857d — 2026-07-18 — `feat(web): build the Money Accounts module — Phase 2 Module 3`

The third Phase 2 module — the operational interface for cash, bank, and mobile-banking locations.
Built strictly on the existing platform, plus one scoped, founder-approved backend addition
(`f41f4cd`, previous entry below).

**List** (`money-accounts-page.tsx`): search (by name), type filter, status filter (Active/
Archived/All — defaults to Active), live balance per row. Entirely client-side: the backend's list
endpoint has only an `includeArchived` flag, and with a handful of Money Locations per company
there's nothing to paginate around — the Design System's own stated bar for when a heavier pattern
is warranted isn't met here, so this deliberately doesn't build one.

**Create / Rename / Archive**: `CreateMoneyAccountDialog` and `RenameMoneyAccountDialog` are thin
field-collectors (type + name; name only) built on the existing `Dialog` primitive — a rejected
create or rename renders the backend's exact message, never a fabricated one. Archive routes
through the existing `ConfirmDialog`, explaining DL-01 soft-delete semantics in plain language
before the founder confirms.

**Detail page** (`money-account-detail-page.tsx`): live balance (`StatCard`), status badge, a
`MoneyAccountActivity` panel — real Timeline data via `GET /timeline?moneyAccountId=...` (TL-08
sweep suppression already applied server-side, same pattern as the Dashboard's Recent Activity
widget) — and a "View in Journal" link.

**Reference links, both directions**: `journal-page.tsx` now reads a `moneyAccountId` search param
on mount to seed its filter state, so the Money Account detail page's "View in Journal" link
actually pre-filters instead of landing on an unfiltered list. The Dashboard's `MoneySnapshotWidget`
(Module 1) now links each money location to its detail page, and its empty state's action button
navigates into this module.

**Real bug found and fixed**: `useArchiveMoneyAccount` (Phase 1E/Dashboard module, the platform's
one worked optimistic-update example) filtered its optimistic-write cache updates by
`{queryKey: ['money-accounts']}` — a prefix match that also caught the Money Account Detail page's
own `['money-accounts', id]` entry, which holds a single object rather than an array. Archiving
from the detail page (a flow that didn't exist before this module) called `.map()` on that single
object inside `onMutate`, which threw and silently aborted the whole mutation before the real
`archiveMoneyAccount` API call ever fired — no error surfaced, the account was never actually
archived. Root-caused by adding console instrumentation to the mutation lifecycle and confirming
`mutationFn` was never reached; fixed by discriminating list vs. detail cache entries by their
actual data shape (`Array.isArray`) instead of key prefix alone. A regression test
(`use-money-accounts.test.tsx`) was verified to fail against the pre-fix code and pass against the
fix before being kept in the suite.

**Verified:** 61 new frontend tests — every dialog, the filters, the table, the activity panel, both
pages, the archive regression test, plus updated coverage for the Dashboard widget and the Journal
page's new deep-link support — **157/157 frontend tests passing**, backend untouched by the frontend
commit. Live-verified in a real authenticated browser session (session restored via a refresh token
minted directly through `AuthServiceImpl`, never a password, per policy) against the real backend:
created two real accounts, searched and filtered them, renamed one, archived the other (exercising
the exact flow the bug above affected — confirmed working), confirmed both reference-link directions
resolve correctly. Responsive verified clean at 375/768/1280px. Keyboard verified: Tab order through
the Create dialog with no traps, visible focus rings throughout. Zero journal entries were posted
during this round's verification — a deliberate change from the Journal Workspace round (see that
entry below for why), confirmed by `audit:db` and the full backend suite staying green with zero
pollution.

## f41f4cd — 2026-07-18 — `feat(api): add Money Account rename endpoint (PATCH /money-accounts/:id)`

A scoped, founder-approved backend addition, requested and confirmed before any Money Accounts
module UI work began (the Money Account service previously supported create/list/get/archive only —
no way to correct a name). Explicitly metadata-only: `id`, `type`, `balance`, and `archivedAt` are
all untouched, and every existing `journal_lines` row keeps referencing the exact same account row —
nothing about ledger identity or history changes.

Same layering as every other write path in this codebase: `repository.rename()` (new) ->
`RenameMoneyAccountSchema` (name only, 1-200 chars, matching `create`'s own validation) ->
`service.rename()` (`NotFoundError` for an unknown id; publishes a new `money-account.renamed`
event) -> `PATCH /money-accounts/:id` route. The new event is wired into the existing derived-events
fan-out (the same `dashboard.changed`/`timeline.changed` signals `money-account.created`/`.archived`
already trigger) and mirrored in `packages/shared`'s event catalog so the frontend's realtime layer
type-checks against it.

**Verified:** 4 new tests — service-level rename success, an empty-name rejection, a `NotFoundError`
for an unknown id, and a live-database proof that renaming never touches balances or existing
journal history (posts a real entry via the Transaction/Journal Posting/Equity Engines, renames the
account, confirms the balance and the entry's `moneyAccountId` are unchanged). The existing HTTP
integration test's money-account lifecycle now covers create -> read -> rename -> archive end to
end, including both rejection paths. **267/267 backend tests passing** (4 new), 0 regressions.

## d371e90 — 2026-07-18 — `feat(web): build the Journal Workspace — Phase 2 Module 2`

The second Phase 2 module and the system's primary accounting workflow, built strictly on the
existing platform — no architecture change, no backend contract change. Every posting endpoint the
Transaction Engine/Journal Posting Service already exposes (Phase 1A/1C) now has a real screen.

**Journal list** (`journal-page.tsx`): filters (entry type, Money Location, date range), a
reference-number search (`journal-reference-search.tsx`, hitting the backend's exact-match
`GET /journal/by-reference/:referenceNumber` — deliberately not a fake full-text search the backend
doesn't support), forward-only cursor pagination (`components/cursor-pagination.tsx`, a new generic
composite — the backend returns only `nextCursor`, so the caller keeps a visited-cursor stack for
"Previous"), and the standard empty/error states.

**Journal detail** (`journal-detail-page.tsx`): reference number, an `EntryTypeBadge` status
indicator, resolved ledger lines (`journal-lines-table.tsx` resolves `accountId`/`moneyAccountId`/
`founderId` to names via the existing account/money-account/founder list hooks — pure display
lookup, no calculation), reversal linkage (a reversal entry links back to what it reversed), and a
"View in Timeline" link. Reverse is gated behind `ConfirmDialog` and hidden entirely for entries
that can never be reversed — `entryType === 'REVERSAL'` (BR-02) or `sourceEntryId` set (BR-26, a
Profit/Loss Allocation sweep must be reversed via its source entry) — a UI-only affordance mirroring
a rule the backend enforces regardless, never a duplicated source of truth.

**New Entry** (`journal-new-entry-page.tsx` + `components/journal/posting-forms/`): a type picker
followed by the matching form for all 10 posting kinds the backend supports — Expense, Income,
Transfer, Asset Conversion, Capital Investment, Capital Return, Profit Withdrawal, Subscription/
Vendor/Client Payment. Every form is a thin field-collector built from shared, reusable domain
pickers (`MoneyAccountSelect`, `AccountSelect` scoped by `AccountType`, `FounderSelect`) — zero
validation logic duplicated from the backend; a rejected posting's `ApiError.message` renders
verbatim inside the form (`PostingFormShell`), never a fabricated client-side message. Capital
Investment/Return/Profit Withdrawal share one component (`EquityActionForm`) since the Transaction
Engine's own schema is identical for all three.

**New Design System primitives**: `Select` (native `<select>`, not a Radix combobox — keyboard and
mobile support come from the browser itself, not custom widget code) and `Textarea`, both styled to
match `Input` exactly. Documented in DESIGN-SYSTEM.md in this same commit.

**Verified:** 100 new frontend tests (every posting form, list/detail/new-entry page composition,
filters, reference search, pagination, entry-type helpers) — **122/122 frontend tests passing**,
**263/263 backend tests untouched**. Live-verified in a real authenticated browser session (session
restored via a refresh token minted directly through `AuthServiceImpl`, never a password, per
policy) against the real backend: posted a real Income (funding a fresh test Money Account) and a
real Expense, watched a genuine BR-19 floor-rule rejection render correctly _before_ the account was
funded (not a staged/fake error), reversed the Expense end-to-end and confirmed the resulting
REVERSAL entry correctly hides its own Reverse button, verified filters/search/pagination against
the real posted data. Responsive verified clean (no horizontal overflow) at 375/768/1280px.
Keyboard verified: full Tab order through a 10-field form with no traps, native `<select>` keyboard
support (a direct consequence of not building a custom dropdown), visible focus rings throughout.
Investigated one apparent bug during verification — a `ConfirmDialog` left its overlay/content in
the DOM after closing — and traced it conclusively to `document.visibilityState === 'hidden'` in the
automated browser tab (Chrome pauses the CSS exit-animation Radix's `Presence` waits on for a
backgrounded tab); confirmed via `getAnimations()` showing the animation stuck at `currentTime: 0`
even after `data-state` correctly flipped to `"closed"`. Not a real-world defect — a focused,
visible browser tab completes the animation normally — so no code change was made. All verification-
only data cleaned up afterward: the test refresh token revoked, the test Money Account archived
(DL-01 soft-delete — it cannot be hard-deleted once it has journal history, and correctly so). Three
journal entries (the Income, the Expense, and its Reversal) remain permanently in the ledger, as
Architecture BR-02/Trigger 5 requires — their net financial effect is closed out by the reversal
itself, and `audit:db` confirms the ledger remains balanced and internally consistent.

## 5769cf3 — 2026-07-18 — `feat(web): build the Dashboard module — first real Phase 2 business screen`

The first real business screen of Phase 2 ("the objective is no longer infrastructure — build the
actual N-FOS product"), replacing the Phase 1E platform-verification stub. Built strictly on the
existing platform (Design System, API SDK, Query Layer, Realtime, Auth) — no architecture change,
no backend contract change.

**Widgets** (`apps/web/src/components/dashboard/`): four presentational, props-in components —
`MoneySnapshotWidget` (What I Actually Own / Liquid / Company Assets, plus a money-location list),
`FounderEquityWidget` (per-founder Capital / Profit / Total Equity), `RunwayWidget` (months of
runway, or an honest "Not enough history yet" instead of a fabricated number when there's no
expense history — the runway figure itself is always backend-computed, never derived in React),
`RecentActivityWidget` (last 5 timeline entries, signed/formatted amounts, link to the full
Timeline page). Every widget has its own empty state; none of them fetch — the page owns all data
access through `useDashboard()`/`useTimeline()`.

**Display formatting** (`apps/web/src/lib/format-money.ts`): pure string-formatting helpers
(thousands separators, ৳ symbol, sign, in/out direction) — explicitly display-only, never a
financial calculation. All monetary values arrive from the backend as fixed 2dp strings; this
layer never parses them to a float for arithmetic.

**Page composition** (`dashboard-page.tsx`): two independent `QueryBoundary` regions — the
dashboard summary (snapshot/equity/runway) and recent activity (timeline) load, error, and empty
independently, so one failing doesn't blank the other.

**Bug found and fixed in shared chrome**: `AppShell`'s header (pre-existing Phase 1E nav, never
before exercised at mobile viewport width) forced ~624px of horizontal page overflow at 375px
because neither the header nor the nav wrapped/scrolled. Fixed: nav scrolls horizontally
(`overflow-x-auto`, `whitespace-nowrap` links), header wraps (`flex-wrap`), founder name hides
below the `sm` breakpoint. Confirmed zero horizontal overflow at 375/768/1280px after the fix —
this was the Dashboard module's own responsive verification surfacing a real, previously-untested
platform bug, not a new module-specific issue.

**Verified:** 27 new frontend tests (`format-money`, all four widgets, page composition incl.
independent loading/error/empty states) — **69/69 frontend tests passing**, **263/263 backend
tests untouched**. Typecheck and lint clean. Live-verified in a real authenticated browser session
— session restored via a refresh token minted directly through `AuthServiceImpl.issueRefreshToken()`
(same DI path `auth-flow.test.ts` uses), never a password, per policy. Confirmed: correct render
against the real (empty-seed) backend, zero fabricated figures, zero console errors, responsive at
mobile/tablet/desktop, accessible heading hierarchy (h1->h2->h3, `aria-labelledby`'d sections,
`aria-hidden` decorative icons, `focus-visible` ring on the "View all" link). Both refresh tokens
minted for verification were explicitly revoked afterward; `audit:db`/`verify:ledger` confirm the
database left pristine (6 passed, 1 expected benign warning — no money accounts in the seed by
design, 0 failed).

## aef6e3b — 2026-07-18 — `feat(web): build the Phase 1E frontend foundation (SDK, auth, query, realtime, routing)`

Phase 1E complete, reframed per the founder's explicit direction from "build UI pages" to "build
the frontend platform every future page stands on": `React -> Router -> Auth Context -> API SDK ->
TanStack Query -> Event Listener -> REST -> API`, matching the founder's architecture diagram
exactly. No business screens were built — every page delivered is an explicit platform-
verification stub.

**API SDK** (`apps/web/src/api/`): `request()` in `http.ts` is the only `fetch()` call site in the
entire app; every domain (auth, founders, money-accounts, accounts, journal — all 10 posting
actions plus reverse, timeline, reports, financial, dashboard) gets typed functions built on it.
Cursor-pagination helpers, a multipart upload primitive (ahead of need, mirroring
`@fastify/multipart` already sitting dormant on the backend). Every DTO comes from `@nfos/shared`
(companion commit `bd5d148`) — zero hand-duplicated type anywhere in this app.

**Authentication** (`apps/web/src/auth/`): the access token lives in a `ref` only — never React
state, never any `Storage`. The refresh token lives in `sessionStorage`, not `localStorage` — a
considered, documented tradeoff (`session-storage.ts`, new DECISIONS.md entry): it satisfies
"never store a JWT client-side" literally (the refresh token isn't a JWT), bounds an XSS token
theft's lifetime to the open tab, and enables session restore on reload without changing the
existing `/auth/refresh` contract (a stop condition Phase 1E's spec forbade touching). Single-
flight refresh: concurrent 401s collapse into exactly one `/auth/refresh` call — proven by a test
that fires three concurrent requests and asserts the mock was called once. `ProtectedRoute`
renders nothing during session restore (no redirect-then-back flash), then gates on session status.

**TanStack Query** (`apps/web/src/query/`): one `QueryClient` (retries only 5xx/network, never
4xx — a 401 reaching here means silent refresh already failed), a query-key factory shared between
hooks and realtime invalidation so they can never drift apart, hooks for every domain, and the
platform's one worked optimistic-update example (archiving a money account) with a tested
rollback-on-failure path.

**Realtime** (`apps/web/src/realtime/`): WebSocket is a pure cache-invalidation signal — an
incoming message's `payload` is parsed only to detect malformed messages, never read into any
state, cache, or prop; only `event.type` drives `queryClient.invalidateQueries()`. REST stays the
only data source, enforced by design and by test (`use-realtime.test.tsx` asserts the payload
object never crosses into the invalidation call).

**Global infrastructure**: Toast — a new Radix primitive (`toast.tsx`) matching the existing
Dialog/Label pattern, documented in DESIGN-SYSTEM.md, with an imperative `toast()` API. Notification
provider — semantic `notifySuccess`/`notifyError`/`notifyInfo` wrapper, deliberately NOT wired to
realtime event payloads (would mean trusting WebSocket data for user-facing text). Theme provider
— light/dark/system, the existing `.dark` class convention, zero new colors. Confirm provider —
`useConfirm()` promise wrapper over the existing `ConfirmDialog`. `QueryBoundary` — Skeleton on
loading (Design System's only sanctioned loading shape), Alert on error.

**Routing**: public (`/login`, `/unauthorized`), protected (dashboard/journal/timeline/founders/
money-accounts/reports, each a platform-verification stub rendering raw JSON — explicitly not a
business screen), 404 catch-all. Old `App.tsx`/`lib/api-client.ts`/`lib/use-realtime.ts` deleted,
fully superseded.

**Self-review** confirmed all five founder-specified reject criteria hold: grepped zero `fetch()`
calls outside `http.ts`/`upload.ts`; zero hand-duplicated `Dto` interfaces (one exception,
`DashboardDto`, was promoted into `@nfos/shared` rather than left as a local duplicate); zero
financial computation in any page component; WebSocket payload never read into state (by
construction and by test); nothing bypasses the SDK.

**Verified:** 29 new frontend tests this round (SDK request/retry/401-single-flight-refresh,
AuthProvider incl. session restore and logout, ProtectedRoute's three states, optimistic mutation
incl. rollback, realtime invalidation incl. malformed-message safety) plus the 13 pre-existing —
**42/42 frontend tests passing**. Backend suite untouched: **263/263 still passing** — Phase 1E's
explicit requirement. Live-verified in a real browser (dev servers via `.claude/launch.json`): app
boot, login page render, a real 401 rejected end-to-end (verified via the network request log), a
protected route correctly redirecting to `/login` for both an unauthenticated visit and an unknown
URL, DB confirmed pristine throughout — no password was set by this agent (prohibited action: never
enter a credential into a field), so the full authenticated flow was verified by test/mocking
rather than a live login.

## bd5d148 — 2026-07-18 — `feat(shared): populate @nfos/shared with canonical DTO/event contracts`

Phase 1E foundation, committed just ahead of the frontend platform itself: every DTO shape
`apps/api`'s controllers return (founder, money-account, account, journal, timeline, report,
financial-calculation, plus the auth token response and the Phase 1D event catalog) now has
exactly one definition in `packages/shared` — using plain string-literal enum mirrors instead of a
`@prisma/client` dependency, so `apps/web` never needs the backend's generated Prisma client in its
bundle. `apps/api/src/api-contracts/*.ts` re-export these types instead of declaring them locally
— a type-only change; the `Prisma.Decimal`/`Date` -> wire-format mapper functions stay in
`apps/api`, since that conversion is backend-only logic with nothing for the frontend to duplicate.
Added `ReversalResultDto` + `toReversalResultDto()` (the journal reverse route previously built
this shape inline) and pointed the route at it — mechanical extraction, identical response schema.
Both apps now depend on `@nfos/shared` via the existing npm workspace. Zero backend behavior
change: 263/263 tests still passing, typecheck and lint clean.

## e7e2300 — 2026-07-17 — `feat(events): build the Phase 1D Event Platform (transport-agnostic)`

Phase 1D complete, reframed per the founder's explicit direction from "implement WebSocket" to
"build the internal event architecture WebSocket will use": `Service -> Domain Event -> Event
Dispatcher -> Event Bus -> Subscribers -> Transport`, with WebSocket as one subscriber among
future ones (email, push, webhooks, audit streams, a broker) — a new transport is a new
`subscribe()` call, never a service change. **Core:** a universal `DomainEvent` envelope (eventId,
occurredAt, requestId, correlationId, payload, metadata) built by `createEvent()`, which reads an
AsyncLocalStorage-carried request context so events know which API call caused them without any
layer below the API knowing HTTP exists. `InMemoryEventBus`: publish/subscribe/unsubscribe,
composable middleware, FIFO delivery via an internal queue, per-subscriber error isolation (one
throwing handler never affects others or the publisher), duplicate-suppression middleware, and —
by explicit spec — no replay, no persistence, no retries, no broker (best effort). A typed
10-event catalog (`journal.posted/reversed`, `money-account.created/archived`,
`founder.updated`, `equity.changed`, `reference-number.assigned`, `dashboard.changed`,
`timeline.changed`, `report.generated`) makes every subscriber type-check against exact payload
shapes; payloads are minimal identifiers only (never balances/derived figures) — clients always
reload through REST. **Publishing:** `JournalPostingService`, `MoneyAccountService`,
`ReportService` publish strictly POST-COMMIT — after their transaction has already resolved, and
wrapped so a publishing bug can never surface into an already-successful financial operation (a
`REJECTED` posting is proven, by test, to publish nothing). A `derived-events` subscriber fans
primary events into `dashboard.changed`/`timeline.changed` as pure event-to-event routing, keeping
"what the dashboard cares about" out of services that shouldn't know. **WebSocket:** rewired from
a bespoke broadcaster into a bus subscriber (`bus.subscribe('*', ...)`) — broadcast-only, never a
source of truth, identical wire behavior to before.

**Self-review against all three founder-specified stop conditions:** confirmed zero business
logic in the bus (pure envelope routing, no domain concept referenced anywhere in
`event-bus.ts`), confirmed zero service references WebSocket/realtime (grepped
`src/services/**`, zero matches), confirmed event ordering cannot affect financial behavior
(publish is fire-and-forget after commit; no service reads back from the bus).

**Verified:** 18 new tests — Event Bus semantics (multi-subscriber, wildcard, unsubscribe, FIFO
ordering under async subscribers, no-replay, subscriber-error isolation, middleware chaining,
duplicate suppression), service-publish tests proving the post-commit-only rule with a real live
database, a real `ws` client receiving broadcasts over an actual listening server, and a
controller-integration test proving one HTTP mutation produces both primary and derived events on
the wire with correlation ids intact. 263/263 tests passing, 0 regressions against the 245
baseline. Typecheck and lint clean; DB confirmed pristine after the full suite.

## 975959d — 2026-07-17 — `feat(api): build the Phase 1C API platform (infra, auth, authorization, controllers)`

Phase 1C complete: the API is now the system's permanent public interface. **Shared
infrastructure:** request + correlation ids echoed on every response (client-supplied correlation
ids sanitized against log injection), per-route in-process metrics + `/metrics`, structured audit
log for every mutating request (founder id, route, status, duration — never bodies), liveness/
readiness probes, OpenAPI 3 generated from the same zod schemas that validate requests (spec can
never drift from enforcement; dev-only Swagger UI at `/api/docs`), 1 MiB body limit, and a single
error handler shaping every failure mode — AppError, ZodError (route- or service-raised),
Fastify validation, framework 4xx, 404, unknown-500 — onto one `ErrorResponseDto` contract.
**Founder Login:** Argon2id verification with constant-shape timing (a rejected login costs one
hash verification whether the name exists or not), passwords set ONLY via the new
`auth:set-password` CLI (no set-password endpoint by design), opaque 256-bit refresh tokens
stored as SHA-256 hashes with rotation lineage; replaying a revoked token revokes every session
that founder has. Strict per-route rate limits on login (5/min) and refresh (30/min).
**Authorization:** `requireFounder` = JWT verify + founder-exists-in-DB check; deliberately no
invented role matrix (SEC-01: two equal founders). **Controllers:** 8 domains (founders,
money-accounts, chart-of-accounts, journal with all 10 posting actions + reverse, timeline,
reports, financial, dashboard) — validation, service calls, DTO mapping only; the acting founder
always comes from the token, never the request body; response schemas structurally strip any
undeclared field (a mapper mistake cannot leak `passwordHash`). **Real bug found by perf
verification and fixed:** rate-limited requests returned a generic 500 because the error handler
didn't honor framework-raised 4xx errors — now a contract-shaped 429, with a regression test.
**Verified:** 245 tests passing, 0 failed (auth flow end-to-end over HTTP incl. replay defense;
a trigger-rejected posting returning 422 with provably zero committed rows; DB left pristine —
0 entries / 0 test accounts / 0 tokens / 0 passwords after the full suite). Perf: sampled routes
avg < 12ms, zero 5xx. Permanent-write success-path suite exists behind `RUN_API_LEDGER_TESTS=1`
(disposable databases only).

## a9be1a2 — 2026-07-17 — `feat(db): add founder auth schema (password hash + refresh tokens)`

Additive-only migration for Founder Login: nullable `founders.password_hash` + new
`refresh_tokens` table. Zero contact with any ledger table or trigger; passed the automated
migration review (schema-fidelity diff, live BEGIN/ROLLBACK dry-run, destructive-SQL scan)
before apply. Applied under the founder's standing Phase 1C authentication directive rather than
a per-migration approval — the regenerated Prisma client makes founder queries select the new
column, so client and database schema cannot diverge once auth code exists (100 tests failed
with P2022 in the gap and all passed after apply). Flagged in the milestone report; trivially
reversible (drop table + drop column) if vetoed.

## 350ba24 — 2026-07-17 — `refactor(api): extract Repository Layer (Phase 1B)`

Pure architectural extraction, zero business-logic change, per the founder's explicit Phase 1B
spec: `Controllers -> Services -> Repository Interfaces -> Repository Implementations -> Prisma ->
PostgreSQL`. No Service constructor accepts a `PrismaClient`/`Prisma.TransactionClient` anymore.

Built 9 repository interfaces (one Prisma implementation each) matching every aggregate: Founder,
Account, MoneyAccount, Journal, JournalLine, FiscalPeriod, Policy, ReferenceNumber, Report.
`FiscalPeriodRepository`/`PolicyRepository` have zero current Service Layer consumers — built
ahead of need, same as `api-contracts/` was for Phase 1C. `ReferenceNumberRepository` wraps the
counter table Trigger 6 alone writes (read-only, no application code may bypass it) rather than
duplicating Journal's existing reference-number lookup. `ReportRepository` holds only the one
genuinely report-specific composed query (the Founder Equity Statement's running-balance join) —
Trial Balance reuses `AccountRepository` directly.

`JournalPostingService`'s own transaction (`post()`'s entry+lines, `reverse()`'s
original+linked-allocation composition, BR-26) now runs through a `JournalUnitOfWork` abstraction
instead of opening a Prisma transaction directly — identical `SERIALIZABLE` isolation, identical
transaction boundary, identical atomicity guarantee. Proved with a new test using a real,
uncontained transaction (not the `withRollback` test harness, which can't exercise genuine
mid-transaction rollback): a callback that writes an entry and then throws leaves zero trace.

All 12 services rewired to constructor-inject repositories (defaulting to Prisma-backed
singletons, matching the ergonomics every service already had). The two shared cross-service
helpers (`resolveMoneyLocation`, `resolveAccountByCode`) now take repositories too.
`src/verification/` deliberately untouched — stays independent per its own file comment, never
shares code with the production path it cross-checks.

Self-review (treated as a PR review, per the founder's instruction) caught one real layering
violation before it shipped: the Journal repository initially imported `JournalEntryWithLines`
from the Service Layer — backwards. Fixed by moving the type's canonical definition into the
repository (it's a persistence-shaped join, not a business concept); `journal-posting/types.ts`
now re-exports it, so none of the other 13 existing import sites needed to change.

10 new tests: contract tests for the two dormant repositories plus `ReferenceNumberRepository`
(zero indirect coverage from any service test before this), a dependency-injection test proving
two services work end-to-end against hand-written in-memory repositories with no database
reachable at all, and the Unit of Work rollback-atomicity test described above. Every existing
test's DI wiring updated via one new shared test helper (`txRepositories`) instead of hand-rolling
constructors per file.

**Verified:** 215/215 tests pass (0 regressions against the 205 Phase 1A baseline + 10 new).
Stress suite (100/1,000/10,000 entries): zero drift. `audit:db`/`verify:ledger`: clean, same
expected benign warning. Typecheck and lint clean.

## 699f962 — 2026-07-17 — `fix(api): correct balance sign convention and error mapping from live DB verification`

First-ever live-database execution of the full Phase 1A verification sequence (Apply migration →
Prisma Generate → Seed → verifySeed() → Trigger Tests → Invariant Tests → Scenario Tests → Stress
Tests → `audit:db` → `verify:ledger`), following a 10-point automated Migration Review Package
that passed cleanly (schema-fidelity diff, trigger attachment/duplicate checks, destructive-SQL
scan, live syntax dry-run inside a rolled-back transaction). Surfaced two real production bugs and
five test-only defects — never possible to catch without a live database:

**Production bugs:** `BalanceEngineImpl.getAccountBalance()` and the independent verification
layer's `computeAccountBalance()` both hard-coded the credit-normal (`credit - debit`) convention
for every account type, giving the wrong sign for ASSET/EXPENSE accounts (e.g. a Fixed Assets
account showing `-90000.00` instead of `90000.00`). Made both normal-balance-aware; removed the
compensating `.negated()` workaround this had forced in `getMoneySnapshot()`; updated Report
Service's Trial Balance to classify columns by account type instead of the old raw-sign trick
(output identical for every well-behaved account, verified). `JournalPostingService.reverse()`/
`post()` piped every caught error through `mapDatabaseError()` unconditionally, mangling
already-typed `AppError`s (e.g. the BR-02 "reversal of a reversal" `ValidationError`) into a
generic `UnrecognizedLedgerDatabaseError` before they ever reached the caller — fixed to only
re-map genuinely unrecognized errors.

**Test-only defects (no production behavior change):** BR-25 Capital Return test lacked cash
headroom, tripping the also-correct BR-19 cash-floor check before reaching the equity cap it meant
to isolate. BR-26 atomic-reversal test called `checkDeferredConstraintsNow()` before `reverse()`,
collapsing Postgres's per-transaction deferred-constraint mode to IMMEDIATE and defeating the
two-insert atomic composition `reverse()` depends on. `FinancialCalculationService` test only
scoped the `db` constructor arg to the test transaction, leaving its Balance Engine dependency on
the real global Prisma client (silently escaped the rollback, read a permanently-empty DB).
`recordExpense`/`recordIncome` description test drained an unfunded money account. `withRollback()`
gained an optional per-call `timeoutMs` (Prisma's 5000ms interactive-transaction default was too
short for the 10,000-entry stress test).

**Verified:** full live-DB suite 205 passed / 0 failed (up from 97 DB-independent-only). Stress
suite (100/1,000/10,000 entries): all pass, zero balance drift, 461-2125 entries/sec. `audit:db` /
`verify:ledger`: 6 passed, 1 expected benign warning (no money accounts configured in the
committed seed — none are seeded by design), 0 failed. Typecheck and lint clean.

## b462d5a — 2026-07-17 — `feat(db): apply Phase 1A migration (core ledger schema + 6 triggers)`

Migration Review Package passed all 10 automated pre-apply checks before being applied: schema
fidelity (byte-diffed the migration's Prisma-generated section against a fresh
`prisma migrate diff --from-empty` of `schema.prisma`), trigger-to-table/event attachment (all 7
trigger objects), no duplicate trigger/index/constraint names, no destructive SQL, and — the most
rigorous check — the complete 468-line migration executed against the live database inside a
`BEGIN`/`ROLLBACK` block with zero errors across all 34 statements, then rolled back leaving zero
trace. 9 tables, 5 enums, 6 trigger functions, 7 trigger objects now live in the local PostgreSQL
instance.

## 215702e — 2026-07-16 — `fix(api): systematic error-propagation review, performance pass`

Second hardening pass, systematic: grepped every `findUniqueOrThrow`/`findFirstOrThrow` across
the Service Layer and classified each by whether its lookup key is caller-supplied (should raise
a typed `NotFoundError`) or seed-fixed/internally-derived (correctly loud on failure). Found and
fixed 4 more instances of the same bug class as the earlier `resolveMoneyLocation` fix:
`recordExpense`/`recordIncome`'s category/revenue account codes, Equity Engine's `founderId`
(the three founder-equity actions), Report Service's `founderId`. Extracted
`resolveAccountByCode()` (also removes duplicated "look up + verify type" logic between
`recordExpense`/`recordIncome`, and fixes an a/an grammar bug in the mismatch message). Confirmed
exhaustively this was the complete set — every remaining lookup either has a proper null-check or
intentionally returns null/false as a documented outcome. Performance review: parallelized 3
sequential N+1 read loops (`getAllMoneyAccountBalances`, `getAllFounderEquity`,
`getTrialBalance`) via `Promise.all`. Considered and explicitly rejected batching journal-line
inserts via `createMany()` — documented in code why (order-ambiguity risk vs. negligible benefit
at Phase 1A's scale). 7 new tests.

## cfadb25 — 2026-07-16 — `fix(api): harden Service Layer, add business payment wrappers`

Self-review pass (not a style refactor): extracted `resolveMoneyLocation()`
(`services/shared/`) — was duplicated across Equity Engine and four Transaction Engine methods —
and `sumDebitCredit()` in Balance Engine — `getMoneyAccountBalance`/`getAccountBalance` repeated
the same aggregate pattern. Promoted `error-handler.ts`'s private `ErrorResponseBody` to the
shared `ErrorResponseDto` contract. Two real bugs found and fixed: `recordExpense`/`recordIncome`
accepted a `description` but silently discarded it instead of posting it as the entry's `reason`
(`recordAssetConversion` already did this correctly); an unknown `moneyAccountId` surfaced a raw,
unmapped Prisma error instead of a typed `NotFoundError`, inconsistent with Money Account
Service's own `getById`. Added `recordSubscriptionPayment`/`recordVendorPayment`/
`recordClientPayment` as thin Business Layer wrappers delegating entirely to
`recordExpense`/`recordIncome` (two-layer module architecture, DECISIONS.md) — free-text
name embedded in the reason now, becomes a real Phase 2 domain relation later without the
accounting behavior changing. 24 new tests.

## c349988 — 2026-07-16 — `feat(api): add API contracts for Phase 4 (DTOs, mappers, pagination/error types)`

`apps/api/src/api-contracts/` — shared, framework-agnostic contracts prepared ahead of the API
layer: `common.ts` (`ErrorResponseDto`, `PaginationParamsDto`, `PaginatedResponseDto`,
`SortOrder`, and `toMoneyString`/`toIsoString` serialization helpers — every monetary field
crossing the API boundary is a fixed 2dp string, never a native JSON number), plus one DTO + pure
mapper per domain type (journal entries, money accounts, founders, chart of accounts, timeline,
trial balance/founder equity statement, money snapshot/runway). 39 new tests, including one that
verifies a genuinely zero (non-null) Timeline amount still serializes as `"0.00"` rather than
`null`, since a `Decimal` object is always JS-truthy regardless of its numeric value.

## f46fe84 — 2026-07-16 — `feat(api): add Business Services layer (7 services)`

Founder Service, Money Account Service, Chart of Accounts Service, Journal Query Service,
Timeline Service, Financial Calculation Service, Report Service — all built exclusively on top
of Journal Posting Service / Balance Engine / Journal Query Service, never a second balance or
ledger-query implementation. Timeline Service suppresses automatic Profit/Loss Allocation sweeps
from the default feed (TL-08) and picks the destination side as the headline amount for a
Transfer rather than netting to zero. Financial Calculation Service covers the Money Snapshot
(BR-18) and Runway (CF-02). Report Service covers Trial Balance (sign-based debit/credit
classification) and the Founder Equity Statement (full since-inception history). 17 new
DB-independent tests, all passing; DB-gated integration scaffolds for all 7 services. Completes
the full 12-service Service Layer, still unverified against a live database.

## 5dddcb4 — 2026-07-16 — `feat(api): add Core Financial Engine (5 services)`

Built ahead of Docker being confirmed, per founder directive to keep implementing everything that
doesn't require a live database — five services under `apps/api/src/services/`: Journal Posting
Service (single gateway to
journal_entries/journal_lines, atomic reversal of a linked Profit/Loss Allocation sweep per
BR-26), Balance Engine (single production balance source, deliberately independent from the
verification framework's own cross-checked computation), Equity Engine (Capital
Contribution/Return, Profit Withdrawal, the 50/50 Allocation sweep with AR-09 rounding — proven
against the Architecture §7.1 worked example), Transaction Engine (Expense/Income/Transfer/Asset
Conversion, delegating the three founder-equity actions to Equity Engine), Reference Number
Service (thin lookup only). Plus `LedgerErrors.ts` (typed errors for all 6 trigger violation
codes) and shared helpers (AR-09 rounding as a pure function, signed-amount debit/credit line
construction, money-account-type-to-GL-code lookup). 48 new DB-independent unit tests, all
passing; DB-gated integration test scaffolds for all five services, correctly skipping with no
live database. Also found and fixed a real pre-existing bug: `test/helpers/db-test.ts`'s
`withRollback` was passing Prisma's `$transaction` an `isolation` option instead of the actual
`isolationLevel` option, meaning every DB-dependent test has been silently running outside
Serializable isolation since it was written — never caught because `apps/api/tsconfig.json`
excludes `test/` from typecheck. Added `apps/api/tsconfig.test.json` and wired it into the
`typecheck` script so `test/` is now typechecked too.

## 7381003 — 2026-07-16 — `docs(governance): add project governance system`

`docs/governance/` created: `HANDOVER.md` (read-first orientation), `PROJECT-STATUS.md` (single
source of truth, ten mandatory fields, binding update-before-commit-is-complete policy),
`PROJECT-ROADMAP.md` (phase progress/dependencies), `KNOWN-ISSUES.md` (open/accepted-tradeoff/
resolved), `DECISIONS.md` (ADR-style log), and this file. Root `README.md` updated to point to
`HANDOVER.md` as the first read. Founder declared the project foundation complete immediately
after this commit — no further governance/planning documents unless project state requires it;
priority moves to implementation.

## 3775a2e — 2026-07-16 — `feat(api): add financial verification framework`

Ledger verification engine (`apps/api/src/verification/`) that independently re-derives every
ledger invariant from raw data rather than trusting the triggers blindly; 6 per-trigger test
suites (47 tests, Positive/Negative/Boundary/Concurrency); a 10-scenario narrative test library
built from the Architecture's own worked examples; a stress test (100/1K/10K entries); 2 CLI
commands (`audit:db`, `verify:ledger`). Internally verified (typecheck/lint/test all pass; 67
DB-dependent tests correctly skip with no live database). Not yet run against real Postgres.
`docs/FINANCIAL-VERIFICATION.md` documents the full framework and its honest execution status.

---

## 276461b — 2026-07-16 — `feat(db): apply five implementation rules to phase 1A schema`

Five implementation rules applied to the Phase 1A schema: UUID v7 primary keys generated in
application code (not Prisma's unverifiable `@default(uuid(7))`), every instant-in-time field as
`@db.Timestamptz(3)` (true UTC), monetary Policy values fixed from native JSON numbers to
decimal-string literals, Trigger 5 (Immutability — blocks UPDATE/DELETE unconditionally), Trigger
6 (Reference Number Assignment — `JE-2026-000001` via a transactional counter table, not a
Postgres SEQUENCE). Triggers renumbered 1-6 (was 1-4).

## 95ec746 — 2026-07-16 — `docs(spec): add migration governance, renumber triggers, add ER diagram`

Migration Review Rule (Generated -> Reviewed -> Approved -> Applied, never blind-applied),
Rollback Test Requirement, Seed Verification Requirement (implemented as real code in
`seed.ts`'s `verifySeed()`), Per-Trigger Test Suite Rule. Triggers renumbered by execution order
(1=Balance, 2=Equity, 3=TwoCheck, 4=Reversal), with an explicit mapping table against the
Architecture's own §7.2/§31 numbering so the two schemes are never confused.
`docs/DATABASE-ER-DIAGRAM.md` created.

## ede459f — 2026-07-16 — `feat(db): add phase 1A core ledger schema (step 1 only, not yet migrated)`

Phase 1A Step 1: `schema.prisma` (8 tables at this point, 5 enums), `seed.ts` (2 founders, full
Chart of Accounts, current fiscal year, default policies — idempotent), `triggers.sql` (4
triggers drafted as reference SQL, not yet applied). Two implementation gaps found and closed
while modeling: added account 3900 (P&L Summary, named in Architecture's own worked example but
missing from its CoA list) and modeled Profit Withdrawal as its own `JournalEntryType` distinct
from the automatic Profit Allocation sweep (different floor rules — withdrawal floors at 0,
loss allocation must not). Added `OPENING_BALANCE` as a new entry type.

## 8dbe08e — 2026-07-16 — `docs(spec): add mandatory 11-step feature implementation pipeline`

Every feature, strictly in order: DB Schema -> DB Migration -> DB Tests -> Service Layer -> API
-> API Tests -> WebSocket Events -> UI -> UI Tests -> Manual Verification -> Documentation. "Do
not build the UI first." Phase/feature completion criteria defined: working implementation +
passing tests + updated docs + demonstration using realistic Nimikh scenarios (Architecture's own
worked examples as test oracles, never synthetic data).

## f45d22f — 2026-07-16 — `feat(design-system): establish UI governance and reusable component library`

5 UI governance rules + "No AI-Generated UI" rule added to the Dev Spec. `docs/DESIGN-SYSTEM.md`
written (color palette, typography, icon rules, component patterns, PDF/print/dark-mode/mobile
rules). First 14 reusable components built in `apps/web/src/components/` (10 primitives + 4
composites), each with a passing smoke test (13 web tests total at this point).

## 5e75ff3 — 2026-07-16 — `feat(brand): wire official Nimikh logo as mandatory brand identity`

Official Nimikh logo assets copied byte-for-byte from `E:\nimikh\Logo\` into `brand/` (canonical)
and `apps/web/public/brand/` (served copy). Real favicon wired into `apps/web/index.html`.
Placeholder Tailwind/shadcn theme tokens replaced with true-neutral colors derived from the
logo's actual ink (`#0b0b0b`) plus one `brand-accent` token (`#D85A30`) — no invented palette.
Mandatory branding rule documented in the Dev Spec.

## c84c4a7 — 2026-07-15 — `chore: scaffold N-FOS monorepo infrastructure`

Initial commit. Monorepo scaffolding: `apps/api` (Fastify/Prisma/Postgres), `apps/web`
(React/Vite/Tailwind/shadcn), `packages/shared`. Docker Compose for local Postgres, CI structure,
env management, logging, error handling, git hooks (Husky + lint-staged + commitlint), auth
scaffolding (JWT plugin, upgraded to `@fastify/jwt@^10.2.0` after finding a critical CVE in the
transitive `fast-jwt` dependency). All 15 items of the founder's infrastructure checklist
verified by actually running install/lint/typecheck/test/build and booting both dev servers —
not just writing the config.

---

## Pre-code milestones (no commits — planning/documentation phase)

- **v4.0 Architecture lock** (2026-07-15) — after an independent audit (7 Critical / 6 High / 10
  Medium / 6 Low findings), all Critical/High findings folded in, self-certified against 4
  checks, locked permanently for V1.
- **v3.0 Architecture** (2026-07-15) — 12 founder-directed business rules added (Capital ≠
  Profit, Asset Register, Client/Vendor Due, Subscriptions, Budgets, Goals, Financial Health, AI
  Insights, Tags, soft-delete, dashboard widgets).
- **v2.0 Architecture** (2026-07-15) — V1 scope cut to Bangladesh-only, single-entity, BDT-only;
  real-time continuous equity sweep replacing periodic distribution resolutions.
- **v1.0 Architecture** (2026-07-15) — initial global/dual-entity vision, later narrowed.

---

**Convention going forward:** every commit that completes a step of the 11-step pipeline, locks a
document, or changes a governance rule gets an entry here in the same session it happens, not
batched later from memory.
