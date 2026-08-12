# NIMIKH FOS — DECISIONS

A log of non-obvious decisions and the reasoning behind them, so the answer to "why did we do it
this way?" is always here, not lost to a chat transcript. Every entry: the decision, the
reasoning, and (where relevant) what was considered and rejected. Never delete an entry, even if
a later decision supersedes it — mark it superseded and link forward.

---

## Sequencing & Process Decisions

### Repository Layer — deferred initially, then explicitly requested for Phase 1B (supersedes earlier reasoning)

**Decision:** During Service Layer construction, a repository-interface abstraction over Prisma
was considered and deliberately NOT built — services call Prisma directly, reasoned at the time
as: Prisma already serves as the data-access layer in a modular monolith, and a repository
interface with only one real implementation would be speculative complexity with no current
second consumer to justify it. **This reasoning is now superseded**: the founder explicitly
requested a Repository Layer as Phase 1B (Repository Interfaces + Prisma Repository
Implementations + Repository Tests), specifically so the Service Layer depends only on interfaces,
never directly on infrastructure — an explicit, deliberate architectural choice, not something to
second-guess when Phase 1B begins.
**Reason (superseding):** Founder's own stated goal — dependency inversion between Service Layer
and infrastructure, as a foundation for testability/substitutability independent of whether a
second Prisma implementation ever exists. **Explicitly scoped as extraction only** — business
logic inside each service must not change when this happens, only what it depends on.
**Date:** 2026-07-16 (initial no-repository-layer reasoning, same day) → 2026-07-16 (superseded,
same day, later) — both decisions happened within the same continuation session; recorded as two
entries rather than one to preserve the reasoning trail per this file's own "never delete, mark
superseded" rule.

### Two-layer module architecture: Business Layer never knows accounting, Accounting Layer never knows business/UI

**Decision:** Every business module (Expense, Income, Investment, Withdrawal, Vendor Payment,
Subscription Payment, Client Payment, and every future one — Invoice, Payroll, Loan, Tax) is
built in exactly two layers. **Business Layer** expresses intent in business-shaped inputs (a
vendor name, an invoice number, a payroll period) and knows nothing about debits, credits, or
account codes. **Accounting Layer** (Transaction Engine, and everything it delegates to —
Equity Engine, Journal Posting Service) is the only code that knows how to translate that intent
into correctly-shaped journal entries. Neither layer reaches into the other's concerns.
**Reason:** Founder's explicit permanent rule (2026-07-16) — keeps every future module (Invoice,
Payroll, Loan, Tax, and Phase 2's real Client/Vendor/Subscription domain models) following the
same shape a new module already has to follow today: business intent flows one direction into
Transaction Engine, which is the sole translator into accounting entries. Directly extends the
already-established "never bypass Transaction Engine / Journal Posting Service" and "never
duplicate financial logic" rules from a single-module constraint into a standing architectural
boundary for the whole project's lifetime.
**Concrete precedent already following this shape:** `recordSubscriptionPayment` /
`recordVendorPayment` / `recordClientPayment` (queued, not yet built) are designed as thin
Business Layer wrappers that delegate to the existing `recordExpense`/`recordIncome` Accounting
Layer methods — a free-text vendor/client/subscription name today, becoming a real Phase 2
domain-model relation later, with the accounting behavior underneath never changing at all.
**Date:** 2026-07-16

### Database foundation before Founder Login

**Decision:** Build the full core ledger (Chart of Accounts, Money Accounts, Founder identity,
Fiscal Periods, Policies, Journal Engine, triggers, opening balances) as "Phase 1A" before
touching authentication at all — overriding the original plan where Founder Login was Feature 1.
**Reason:** The founder's own framing: "the ledger is the expensive-to-change permanent
foundation, auth is cheap to redo later." Once real transactions exist against a schema, changing
that schema is a migration with data-integrity risk; login/auth can be rebuilt at any time with no
data-loss risk.
**Date:** 2026-07-16

### The 11-step feature implementation pipeline, strictly ordered

**Decision:** Every feature: DB Schema -> DB Migration -> DB Tests -> Service Layer -> API -> API
Tests -> WebSocket Events -> UI -> UI Tests -> Manual Verification -> Documentation. Never start a
later step before an earlier one is done and verified. "Do not build the UI first."
**Reason:** A financial system's correctness lives in the database and the accounting engine, not
the UI. A feature with a polished screen and no working trigger underneath is a mockup, not a
feature — and mockups are explicitly not what this project ships.
**Date:** 2026-07-16

### Migration Review Rule: Generated -> Reviewed -> Approved -> Applied

**Decision:** No migration is ever blind-applied. `prisma migrate dev --create-only` generates
without applying; the full SQL is read line-by-line; the founder explicitly approves it; only
then does it run against the live database.
**Reason:** For a financial system, "it compiles" is not the same as "a human understood and
approved every CREATE/ALTER/TRIGGER before it touched real data."
**Date:** 2026-07-16

### Rollback Test Requirement for every non-additive migration

**Decision:** Apply -> Rollback -> Apply Again, tested on a scratch database, before a migration
is considered done. Prisma doesn't auto-generate down-migrations, so each one ships with a
hand-written rollback script.
**Reason:** A financial system's schema history is not a place to discover irreversibility after
the fact.
**Date:** 2026-07-16

### Verification framework re-derives invariants independently, never trusts the triggers

**Decision:** `apps/api/src/verification/` computes every balance two independent ways (Prisma
aggregate API + raw SQL) and compares; the invariant test suite deliberately bypasses the
triggers (`bypassTriggersForTest`, a scoped `session_replication_role = replica`) to construct bad
states and prove the verification engine actually catches them, not just that it runs.
**Reason:** "What if the trigger itself is wrong?" — the six triggers are supposed to make
certain ledger states unwritable, but that claim shouldn't be trusted blindly. A permanent,
independent verification layer catches a trigger bug, a manual DB intervention, or a future
migration mistake that a write-time-only defense would miss.
**Date:** 2026-07-16

### Docker Desktop as the standard local dev environment (no substitute)

**Decision:** When Docker was found missing, the founder chose to install Docker Desktop
themselves rather than substitute a cloud Postgres instance or a native local install.
**Reason:** Founder's explicit instruction — Docker Compose is "the standard local dev
environment for this project, do not replace it." Keeps dev/prod parity and matches the
already-written `docker-compose.yml`.
**Date:** 2026-07-15 (installed and confirmed running 2026-07-17 — see KNOWN-ISSUES.md)

### Five Living Governance Documents (this folder)

**Decision:** Maintain `PROJECT-STATUS.md`, `PROJECT-ROADMAP.md`, `CHANGELOG.md`,
`KNOWN-ISSUES.md`, `DECISIONS.md`, and `HANDOVER.md` in `docs/governance/`, updated after every
completed task/milestone, summarizing (never duplicating) the Architecture/Dev Spec/Design
System/Financial Verification docs.
**Reason:** The project has grown large enough that neither a new agent nor the same agent
returning months later can reliably reconstruct full context from the primary documents alone —
those documents describe _what the system should do_, not _where implementation currently stands_.
Standard enterprise practice for exactly this gap.
**Date:** 2026-07-16

---

## Architectural Decisions

### Single shared PostgreSQL instance — no sync/multi-copy architecture

**Decision:** Both founders are remote clients of one database server (self-hosted or private
VPS, Tailscale-restricted). No local-first or multi-copy sync architecture, ever, in V1.
**Reason:** This is what makes the Two-Check Rule's serializable-transaction concurrency
guarantee actually meaningful. A synced-replica implementation would silently reintroduce the
exact race conditions the architecture exists to prevent. Originally only implied
(pre-audit finding F12); hardened to an explicit constraint in v4.0.
**Alternatives considered:** Two independently-synced local databases — rejected outright, not
just deprioritized, because it reopens conflict-resolution complexity the whole design avoids.
**Date:** 2026-07-15 (v4.0 lock)

### Trigger-level enforcement over application-level convention

**Decision:** The Equity Change Rule and Two-Check Rule are enforced by PostgreSQL triggers, not
just service-layer code.
**Reason:** A database-level guarantee holds even if application code has a bug. This is the
entire point of a trigger versus a convention — stated explicitly in the Architecture (§7.2)
and re-affirmed by the Verification Framework's own reasoning (see above).
**Date:** 2026-07-15 (Architecture v3.0/v4.0)

### Personal Money != Company Money — three tracked founder balance components

**Decision:** Each founder's equity is split into Capital Balance, Profit Share Balance, and Loan
Balance — never merged into one number.
**Reason:** A single merged balance can't distinguish "money I put in and can get back" from
"my share of profit" from "money I've drawn beyond what I actually own." Conflating them was the
original v2.0 design; corrected in v3.0 after founder review.
**Date:** 2026-07-15 (v3.0)

### Capital Return capped by combined net position, not Capital Balance alone

**Decision:** `Available Capital Return = max(0, Capital Balance + min(0, Profit Share Balance))`
— if Profit Share is negative, it reduces returnable Capital, down to a floor of zero.
**Reason:** Audit finding F7 (Critical): without this, a founder whose losses have already
absorbed their capital could still withdraw the full original contribution, extracting money the
partnership doesn't actually have on their account while the co-founder absorbs the shortfall
alone.
**Date:** 2026-07-15 (v4.0, folding in audit finding F7)

### The Two-Check Rule — equity sufficiency AND cash sufficiency, both required

**Decision:** No outflow posts unless (1) the relevant equity/liability balance is sufficient AND
(2) the _specific_ Money Location selected currently holds enough money.
**Reason:** Audit finding F8 (Critical, "the single most important fix in this audit") — a
founder's total equity being large doesn't mean a specific bank account holds the cash; the rest
of net worth might sit in Fixed Assets or uncollected Client Due.
**Date:** 2026-07-15 (v4.0, folding in audit finding F8)

### Real-time continuous profit/loss sweep, not periodic distribution resolutions

**Decision:** Founder equity updates on every revenue/expense posting (event-driven), not via
periodic (e.g. monthly/quarterly) distribution resolutions.
**Reason:** Founders wanted equity to always reflect current reality rather than lag behind a
formal periodic process; the original architecture (v1.0) used a dual-approval waterfall model,
replaced when V1 scope was cut to real-time (v2.0).
**Alternatives considered:** Periodic dual-approval distribution waterfall — this was the actual
v1.0 design, superseded, not merely considered.
**Date:** 2026-07-15 (v2.0)

### UUID v7 primary keys, generated in application code

**Decision:** Every primary key is UUID v7, generated by `apps/api/src/lib/id.ts`'s
`generateId()` (the `uuid` package's `v7()`), not via Prisma's `@default(uuid(7))` schema syntax.
**Reason:** That Prisma syntax is accepted by `prisma validate`/`generate` at the pinned version
(5.22.0), but no actual v7 generation logic could be found in the generated client runtime.
Rather than trust an unverifiable code path in a financial system, generation moved to a
directly-testable function, empirically confirmed correct. v7 (over v4) chosen specifically for
better B-tree index locality on every foreign-keyed insert.
**Date:** 2026-07-16

### Reference numbers via a transactional counter table, not a Postgres SEQUENCE

**Decision:** `JE-2026-000001` reference numbers are assigned via a plain
`reference_number_counters` table, updated inside the same transaction as the journal entry
insert, not a `SEQUENCE` object.
**Reason:** A real SEQUENCE's `nextval()` is deliberately non-transactional (that's what makes it
fast) — a value it hands out is never given back if the consuming transaction rolls back, which
would create permanent gaps. This project needs gap-free numbering for financial audit purposes,
so the (small, deliberate, accepted) contention cost of a real table update is the correct
tradeoff.
**Date:** 2026-07-16

### No stored balance columns anywhere — every balance computed live

**Decision:** Neither `MoneyAccount` nor equity `Account` rows store a `balance` field. Every
balance is `SUM(debit) - SUM(credit)` (or the equity-side inverse) computed live from
`journal_lines`.
**Reason:** A cached balance column is a second source of truth that can drift from the ledger —
directly contradicts Architecture §1's "every taka has exactly one financial truth." At Nimikh's
actual data volume (hundreds to low thousands of entries/year) this costs nothing in practice
(confirmed by Audit finding F30, "performance bottleneck" concerns don't apply at this scale).
**Date:** 2026-07-16 (schema design, consistent with Architecture §31 from the start)

### V1 scope cut to Bangladesh-only, single-entity, single-currency (BDT)

**Decision:** Removed from V1: Delaware/Singapore holding entity, multi-entity accounting, ERQ
tracking, foreign currency/FX engine, USD-pegged payroll, international compliance/banking/tax,
global payment gateways. All preserved as Future Version (Architecture §30), not deleted from
ambition.
**Reason:** Founder's explicit scope decision to ship something usable daily rather than build
toward eventual international complexity first. Schema reserves entity/currency fields (unused,
fixed to single values) so this expansion is additive later, never a rebuild.
**Date:** 2026-07-15 (v2.0)

### Documents split: locked Architecture vs. evolving Development Specification

**Decision:** `NIMIKH-FOS-ARCHITECTURE.md` (vision, business rules, accounting rules, DB
philosophy, security, modules) is locked and never edited again for V1. Everything
implementation-detail (schema columns, API approach, UI screens, phase acceptance criteria,
testing strategy) lives in the separately-evolving `NIMIKH-FOS-DEVELOPMENT-SPECIFICATION.md`.
**Reason:** Founder's explicit request, after the audit — keeps "what must never change" cleanly
separated from "what will obviously be refined while building."
**Date:** 2026-07-15

### Only the official Nimikh logo, ever, no exceptions

**Decision:** No new/redesigned/placeholder logo anywhere, on any surface, ever — not even
temporarily in a test/demo screen.
**Reason:** Founder mandate. Brand identity is not implementation detail to iterate on.
**Date:** 2026-07-16

### No AI-Generated UI — every screen assembled from a shared component library

**Decision:** No screen is ever a one-off hand-built layout; every screen is composed from
`apps/web/src/components/ui/`, extended there first if a new pattern is genuinely needed.
**Reason:** Founder mandate, given right after praising the branding work's discipline — keeps
visual consistency across web/PDF/print/future-Android without relying on every future session
"remembering" the design system by convention alone.
**Date:** 2026-07-16

### Repository Layer: a JournalUnitOfWork abstraction, not a transaction-capable repository method

**Decision:** `JournalPostingService` (the only service that composes more than one repository
write atomically — `post()`'s entry+lines, `reverse()`'s original+linked-allocation pair for
BR-26) depends on a `JournalUnitOfWork` interface (`runSerializable(fn)`, handing `fn` tx-scoped
`JournalRepository`/`JournalLineRepository` instances) instead of either (a) repositories exposing
their own `$transaction`-shaped method, or (b) the service still taking a raw `PrismaClient`/
`Prisma.TransactionClient` for this one case.
**Reason:** Both alternatives would have broken "No Service may directly depend on Prisma" for
exactly the one service that most needs the guarantee protected (the atomic-reversal composition,
BR-26). The Unit of Work is the only design that lets `JournalPostingService`'s constructor take
zero Prisma-shaped types while still preserving the exact same `SERIALIZABLE` transaction boundary
it had before the extraction — proven by a dedicated test using a real, uncontained transaction
(`test/repositories/journal-unit-of-work.transaction.test.ts`).
**Date:** 2026-07-17

### ReferenceNumberRepository wraps the counter table, not a journal-entry lookup

**Decision:** `ReferenceNumberRepository` persists `ReferenceNumberCounter` (read-only —
`findCounterForYear`), the table Trigger 6 alone writes. `ReferenceNumberService`'s existing
"find an entry by its reference number" method was rewired to reuse `JournalRepository.
findByReferenceNumber` directly, not a method on this repository.
**Reason:** The founder's Phase 1B spec explicitly listed `ReferenceNumberRepository` as an
expected repository, but the lookup ReferenceNumberService already had is genuinely a
journal-entry query (identical to one JournalRepository already provides) — giving
ReferenceNumberRepository its own copy would have been exactly the duplicate query fragment the
same spec's Code Quality section says to avoid. The counter table was the only remaining aggregate
this name could faithfully wrap without duplicating something else.
**Date:** 2026-07-17

### Passwords are set only via a local CLI, never an API endpoint

**Decision:** `npm run auth:set-password -- "<founder name>"` (interactive hidden prompt,
Argon2id, ≥12 chars) is the ONLY way a founder password is ever set or reset. No signup, no
set-password, no reset endpoint exists.
**Reason:** A private 2-founder system has no self-service identity lifecycle to secure — an
unauthenticated password-setting endpoint would be an attack surface with no legitimate user,
and an authenticated one is a bootstrap paradox (no password exists yet to authenticate with).
Both founders have local access to the machine hosting the database; a CLI there is strictly
smaller surface. Passwords never pass through argv (shell history) — interactive prompt only.
**Date:** 2026-07-17

### Refresh tokens: hashed at rest, rotated on every use, replay revokes everything

**Decision:** Refresh tokens are 256-bit opaque randoms; the database stores only a SHA-256
hash. Every `/auth/refresh` revokes the presented token and links it to its replacement
(`replaced_by_token_id` lineage). Presenting an already-revoked token revokes EVERY active
session that founder has and fails the request.
**Reason:** A database leak must not yield usable sessions (hashes only). Rotation bounds the
lifetime of any single stolen token to one use. The replay response treats "old token seen
again" as indistinguishable from theft — for two founders, forcing an occasional extra login is
vastly cheaper than the alternative failure mode of a silently-cloned session. JWT access tokens
stay short-lived (15m) and stateless; revocation precision lives entirely on the refresh side.
**Date:** 2026-07-17

### Auth migration applied under the standing Phase 1C directive, not a per-migration approval

**Decision:** `phase_1c_founder_auth` (additive-only: nullable `founders.password_hash`, new
`refresh_tokens` table) was applied without a fresh founder-approval round-trip, after passing
the same automated review used in Phase 1A (schema-fidelity diff, live BEGIN/ROLLBACK dry-run,
destructive-SQL scan, zero ledger-table contact).
**Reason:** The founder's Phase 1C directive explicitly ordered Authentication (whose schema
needs the Founder Login fields the Phase 1A schema itself documents as deferred to exactly this
feature), enumerated stop conditions that deliberately exclude additive non-ledger migrations,
and instructed autonomous continuation. Mechanically, the regenerated Prisma client selects
`password_hash` in every founder query — client and database cannot diverge once auth code
exists (100 tests failed during the gap; 245 passed after apply). The Migration Review Rule's
substance (never blind-applied; reviewed first) was honored via the automated review; the
decision and its trivial reversibility (drop table + column) were flagged in the milestone
report for veto.
**Date:** 2026-07-17

### Frontend token storage: access token in memory, refresh token in sessionStorage

**Decision:** The access token (a JWT) is held only in a React ref, never in component state,
never in any browser `Storage` — it does not survive a reload. The refresh token (an opaque
256-bit random, not a JWT) is stored in `sessionStorage`, not `localStorage`
(`apps/web/src/auth/session-storage.ts`).
**Reason:** Phase 1E's instruction was explicit — "Never store JWT in localStorage. Keep access
tokens in memory." — and also required session restore on reload, plus forbade changing the
existing `/auth/refresh` contract (a stop condition). A pure in-memory refresh token cannot
survive a reload at all, so "session restore" would be impossible without either persisting the
refresh token somewhere or having the backend set an httpOnly cookie (a contract change, off the
table). `sessionStorage` is the considered middle point: it satisfies "never store JWT" literally
(only a non-JWT opaque token is stored, and only there), bounds a token theft's useful lifetime to
the open tab (cleared on tab close, unlike `localStorage`), and needs zero backend changes. A
cookie-based flow would be strictly better and is the natural next step if the backend contract is
ever revisited.
**Date:** 2026-07-18

### `packages/shared` becomes the single source of DTO/event contracts (frontend + backend)

**Decision:** `packages/shared/src/` — previously an empty placeholder — now holds every DTO shape
`apps/api`'s controllers return, plus the Phase 1D event catalog, as plain TypeScript interfaces
(enums re-declared as string-literal unions, deliberately NOT importing `@prisma/client`).
`apps/api/src/api-contracts/*.ts` re-export these types instead of declaring them locally;
`apps/web`'s SDK imports them directly. One exception found during self-review — `DashboardDto`
was initially declared only in the frontend endpoint file since the backend route builds that
shape inline with no named export — promoted into `@nfos/shared` too rather than left as the one
duplicate in the codebase.
**Reason:** Phase 1E's explicit rule: "Never duplicate DTOs manually. Generate strongly typed API
functions for every controller." `packages/shared`'s own file header had said since the original
infra-scaffolding session that "Phase 1 introduces the first real contracts here" — this completes
already-planned infrastructure, not a new architectural decision. The type-only re-export in
`api-contracts/` keeps the change additive to `apps/api` (zero behavior change, verified by the
full 263-test backend suite staying green throughout).
**Date:** 2026-07-18

### Documentation reconciliation before RC1; "Phase 2" naming divergence recorded, not resolved by renaming

**Decision:** Ahead of Release Candidate (RC1), a full documentation reconciliation was performed
(`docs/governance/VERSION-1-FEATURE-COVERAGE.md`, new). It found that `PROJECT-STATUS.md`/
`CHANGELOG.md`'s "Phase 2 Module 1-7" (the seven business screens: Dashboard, Journal, Money
Accounts, Chart of Accounts, Timeline, Reports, Founder Settings) and `PROJECT-ROADMAP.md`'s
"Phase 2" (Money In/Out + Asset Register + Client/Vendor Due + Timeline, per the Dev Spec) are
different scopes that happen to overlap on two components (Money In/Out, Timeline). Rather than
renaming either after the fact — which would rewrite history that CHANGELOG.md and prior milestone
reports already recorded under the "Phase 2 Module 1-7" name — both terms are kept, and
`PROJECT-ROADMAP.md`/`HANDOVER.md` were updated with explicit cross-references explaining the
overlap. `PROJECT-ROADMAP.md`'s Phase 1 (1A-1E) is now marked 100% complete and its Phase 2 bar
corrected from "0% NOT STARTED" to reflect the two completed components, since both were stale
relative to reality by the time this reconciliation ran.
**Reason:** The founder's directive was explicit: identify inconsistencies and reconcile
documentation, not silently rewrite prior history under a new taxonomy. Renaming "Phase 2 Module
1-7" retroactively would break every existing CHANGELOG.md entry and commit message that already
uses that name. Keeping both names with an explicit cross-reference is more honest than picking one
and hiding the other.
**Date:** 2026-07-19

### MFA (Architecture §24 SEC-02) confirmed never implemented — logged, not silently dropped

**Decision:** The documentation reconciliation confirmed, by direct code inspection, that MFA/TOTP
was never built: `apps/api/src/routes/auth.ts` hardcodes `mfaVerified: false` in every issued
access token, and no TOTP enrollment/verification code exists anywhere in the codebase. This had
never been flagged in any prior governance document despite SEC-02 being explicitly in V1's locked
security scope. It is now recorded in `VERSION-1-FEATURE-COVERAGE.md` as a DEFERRED item, not
silently left undocumented.
**Reason:** Financial correctness and audit honesty require that gaps against the locked
Architecture be visible, not just gaps against whatever was most recently reported as "complete."
No source code was changed to address this — per the founder's explicit "documentation only, no
new feature development" instruction for this task — it is logged for a future security-hardening
phase to pick up.
**Date:** 2026-07-19

### Rollback bookkeeping: delete the `_prisma_migrations` row directly, not `migrate resolve --rolled-back`

**Decision:** The Rollback Verification Test's drill (`apps/api/src/cli/verify-rollback.ts`) marks a
migration as no-longer-applied, after running its hand-written `rollback.sql`, by directly deleting
that migration's row from `_prisma_migrations` (`DELETE FROM "_prisma_migrations" WHERE
migration_name = $1`) rather than calling `prisma migrate resolve --rolled-back <name>`.
**Reason:** `prisma migrate resolve --rolled-back` was tried first and rejected with error `P3012`
("cannot be rolled back because it is not in a failed state"). That command exists only to recover
Prisma's bookkeeping after a migration failed mid-apply — it has no mode for recording an
intentional, successful rollback of a healthy migration, which is exactly the scenario the
Development Specification's Rollback Test Requirement describes. Prisma has no first-class command
for that scenario at all; this is precisely why the Rollback Test Requirement mandates a
hand-written rollback script in the first place rather than relying on Prisma tooling end-to-end.
Deleting the row directly is the documented-equivalent workaround (it makes a later `prisma migrate
deploy` treat the migration as never-applied and re-run it, which is the desired effect) and was
verified to work correctly across two full apply → rollback → reapply cycles against a disposable
scratch database.
**Date:** 2026-07-19

### Tags: no color field, no attachment UI on any existing entity

**Decision:** The `Tag` model has exactly the fields the Development Specification's schema list
names — `id`, `name`, `archived_at` — no color. And no page in the app (Money Accounts, Journal,
Timeline, Chart of Accounts) gained a tag-attachment UI; the generic `entity_tags` attach/detach
API and the reusable `EntityTagPicker` component were built and tested against a synthetic entity
type, never wired into a real one.
**Reason:** The founder's directive for this item was explicit: "reusable tagging system that can
serve as shared infrastructure for future modules... Avoid entity-specific shortcuts," naming
Company Asset Register, Documents Vault, and Client/Vendor Due as the intended future consumers —
none of which exist yet. A color field wasn't in the locked spec's schema, so adding one would have
been inventing scope. Wiring the picker into an existing entity that was never specified as
taggable would have been the opposite mistake: an entity-specific shortcut dressed up as an
integration. Both were left out on purpose, not overlooked.
**Date:** 2026-07-19

### EntityTagDto redesigned mid-build to nest the tag, not just reference it

**Decision:** `GET /tags/entities/:entityType/:entityId` returns `EntityTagDto[]` — each with the
attachment's own `id` (needed to detach) AND the full nested `tag: TagDto` (needed to render a
chip's name/status) — rather than the originally-drafted flat shape (just `id`/`tagId`/
`entityType`/`entityId`, tag details fetched separately). The repository method was renamed
`listTagsForEntity` → `listAttachmentsForEntity` to match.
**Reason:** Caught while building `EntityTagPicker`: a flat `EntityTagDto` would force the picker
component into a second lookup (join attachments against the separately-fetched tag list
client-side) just to render a chip with a name and a working detach button — exactly the kind of
derived-data assembly the "React performs zero calculations, REST is the only source of truth"
rule (Financial Reports module) extends to structural data as much as financial figures. Fixed
before any consumer existed to depend on the wrong shape.
**Date:** 2026-07-19

### MFA recovery is CLI-only break-glass — no recovery codes

**Decision:** The only way to recover a founder locked out of TOTP is `npm run auth:reset-mfa --
"<founder name>"` (new CLI, mirrors `auth:set-password` exactly — clears the encrypted secret and
the enabled flag; the founder re-enrolls from scratch). No recovery codes are generated, stored, or
shown anywhere.
**Reason:** Architecture §24 explicitly left MFA-recovery design as a "build-time decision," not
specified. The roadmap's own item-2 entry offered two options (recovery codes, or a CLI break-glass
reset); the founder chose the CLI path explicitly, matching the already-locked precedent that
passwords are CLI-only too (a private 2-founder system has no self-service identity lifecycle to
secure, and a stored/downloadable recovery code is itself a credential that can leak).
**Date:** 2026-07-20

### Disabling MFA requires password AND a current TOTP code — a session token alone is insufficient

**Decision:** `POST /auth/mfa/disable` re-verifies the founder's current password (Argon2id, same
timing-safe path as login) AND a current TOTP code against the still-enabled secret, both required,
before clearing `mfaEnabled`/`mfaSecretEncrypted`. An already-authenticated access token
(`mfaVerified: true`) is not, by itself, sufficient to turn MFA off.
**Reason:** Founder's explicit instruction: the exact lever a stolen/hijacked session would pull to
strip the account's second factor must not be a single ambient credential — the same reasoning
already applied to refresh-token replay defense (a compromised long-lived credential should not
compound into further privilege loss unchecked).
**Date:** 2026-07-20

### TOTP secrets: application-level encryption, not plaintext, not a hash

**Decision:** `Founder.mfaSecretEncrypted` stores `<ivBase64>.<authTagBase64>.<ciphertextBase64>`
(AES-256-GCM, random IV per encryption call) via a new `lib/mfa-encryption.ts`, keyed by a
dedicated `MFA_ENCRYPTION_KEY` env var (32 bytes, hex) — not derived from or shared with
`JWT_ACCESS_SECRET`/`JWT_REFRESH_SECRET`.
**Reason:** A TOTP secret is a live credential the server must recover verbatim to check a 6-digit
code, so — unlike a password — it cannot be a one-way hash. Founder's explicit instruction ruled
out plaintext-at-rest (relying on general DB/disk encryption alone) in favor of column-level
encryption specifically. A dedicated key (not reusing a JWT secret) was chosen because the two have
different rotation contracts: rotating a JWT secret invalidates sessions (cheap, expected);
rotating an encryption key without re-encrypting existing secrets would strand them permanently
undecryptable (expensive, surprising) — conflating the two would make JWT-secret rotation
unexpectedly dangerous.
**Date:** 2026-07-20

### MFA rollout is opt-in per founder, never a forced cutover

**Decision:** A founder without MFA enrolled keeps logging in with password only — `authenticate`
only requires `mfaVerified: true`, which a non-enrolled founder's login already satisfies
unconditionally. MFA becomes mandatory for a specific founder only once they complete enrollment
themselves; nothing in this shipment force-locks either founder out.
**Reason:** Architecture SEC-02 says MFA is "mandatory," but literally enforcing that at the moment
this shipped would have locked out both founders immediately (neither had it enrolled, and neither
even has a password set yet — a pre-existing, documented operational prerequisite this agent does
not perform). Founder's explicit rollout instruction: enroll first, enforce per-founder from that
point on, never a system-wide hard cutover with no path to compliance already built.
**Date:** 2026-07-20

### Audit Trail: a new, separate `audit_events` table — never columns on `journal_entries`

**Decision:** The hash chain (Architecture §22 AT-02) lives in a brand-new `AuditEvent` table,
cross-referenced to the journal by `entityId`, not as new columns on `journal_entries`/
`journal_lines`.
**Reason:** AT-03 says explicitly: "the financial trail (reversal-only journal) and the behavioral
trail (event log) are separate but cross-referenced." §31's own schema sketch independently lists
`audit_events` as its own planned table under Governance & Docs. The roadmap item's own scope
description says the same. This resolves the one place the roadmap directive's plain-language
framing ("every journal entry must participate in a hash chain") could have been read as requiring
a schema change to the ledger itself — it doesn't; every journal action gets a corresponding
`audit_events` row instead, which is what all three sources actually specify.
**Date:** 2026-07-20

### Audit chain: single global monotonic sequence, not per-entity

**Decision:** One `sequence` column, one chain, covering every audited action regardless of type.
**Reason:** Founder's explicit instruction. A per-entity-type chain would let an attacker delete or
reorder rows within one entity's own sub-history without disturbing any other entity's chain —
a single global chain means any tampering anywhere breaks verification from that point forward,
which is the stronger guarantee.
**Date:** 2026-07-20

### Audit writes are best-effort and independent of financial writes — wired via the event bus

**Decision:** `audit_events` rows are appended by an ordinary event-bus subscriber
(`events/audit-chain.subscriber.ts`), POST-COMMIT, exactly like the WebSocket broadcast and
derived-events subscribers already are — never inside the same transaction as a journal post or
other business write. A failure here is isolated by the bus's own existing per-subscriber error
handling (log and drop) and can never fail or roll back the operation that triggered it.
**Reason:** Founder's explicit instruction: "Financial writes must remain independent from audit
writes. Ledger commit must never fail because the audit subsystem failed." This also matches an
extension point the codebase had already anticipated — `plugins/event-platform.ts`'s own comment
named "audit streams" as a future subscriber before this module existed.
**Date:** 2026-07-20

### Sequence gaps are FAIL-level tampering evidence, not a benign "missed write" — correcting an initial assumption

**Decision:** `verify:audit-trail`'s sequence-continuity check reports FAIL on any gap, not WARNING.
**Reason:** The initial design (and its own code comments) assumed a gap could legitimately arise
from the same best-effort-delivery corollary as the decision above — a dropped write leaving a
"hole." Writing this check's own test suite disproved that: because `sequence` is computed by
reading the chain's current tip inside the SAME transaction as the insert (never a native Postgres
SEQUENCE — the identical reasoning already applied to `ReferenceNumberCounter`, since a real
SEQUENCE's `nextval()` isn't transactional and permanently burns a value on rollback), an
attempt that never commits never consumes a number either — the next real write simply reuses it.
There is therefore no such thing as a benign gap under normal operation; a gap can only mean a row
was deleted (typically paired with re-chaining everything downstream to also keep the hash checks
clean, which is exactly why sequence continuity is its own independent check) or a numbering bug.
Both are FAIL-level, same as a broken hash link. All three places this reasoning had been written
down incorrectly (schema.prisma, the subscriber, the CLI) were corrected before this was reported
done — this is recorded here specifically so a future session doesn't "fix" the FAIL back to WARNING
based on the same wrong intuition the original comments had.
**Date:** 2026-07-20

### TOTP secret precedent extended: SHA-256 via node:crypto, no new dependency, for the audit hash chain too

**Decision:** `lib/audit-hash.ts` uses `crypto.createHash('sha256')`, the same built-in module
already used for refresh-token hashing and MFA-secret encryption.
**Reason:** No cryptographic requirement here calls for anything other than a standard, fast,
collision-resistant hash — SHA-256 is the unsurprising choice and keeps the project's "crypto lives
in `lib/`, in TypeScript, unit-tested directly" convention consistent across every security-adjacent
feature so far.
**Date:** 2026-07-20

### Bank Reconciliation: BR-04/BR-07/BR-16 explicitly out of scope, not silently built as hidden dependencies

**Decision:** Reconciliation tracks a `COMPLETED`/`IN_PROGRESS` status per Money Account per
period, with no fiscal-period lock mechanism (BR-04) gating it, and no dual-founder confirmation
workflow (BR-07) anywhere in this module — even though BR-16 ("a month cannot lock until every
account tied to it is Reconciled") is the rule that names Reconciliation as a prerequisite for
locking.
**Reason:** Research (before any code was written, per instruction) found that BR-04 and BR-07 have
never been built anywhere in the codebase — `FiscalPeriodRepository` exists with zero service/route
consumers, and no `confirmations` table or dual-approval workflow exists despite being named in
§31's own schema sketch. Building either as undiscussed scope inside "Bank Reconciliation" would
have been a large, unplanned expansion the founder never asked for. Reported the gap; founder
ruled explicitly: out of scope for this item. BR-16's actual _gate_ simply has nothing to attach to
yet — revisit when Fiscal Period Locking becomes its own roadmap item (it currently isn't one in
the 18-item list).
**Date:** 2026-07-21

### Bank Reconciliation: every correction posts through the existing Transaction Engine / Journal Posting Service — the module owns zero ledger-writing code

**Decision:** `ReconciliationServiceImpl` never constructs a raw journal write. A Wrong Amount /
Wrong Date correction calls `JournalPostingService.reverse()` then `.post()` with lines built by a
pure, separately-tested function (`buildCorrectedLines`/`copyLinesUnchanged`); a Duplicate
reversal calls `.reverse()` directly; an Unknown classification calls whichever `TransactionEngine`
method matches the founder's chosen type (`recordExpense`, `investCapital`, etc.) — the exact same
calls a founder's own manual Journal Workspace entry would make.
**Reason:** Founder's explicit financial-safety constraint: "the reconciliation engine must never
modify journals... it may only create reconciliation state." The only way to satisfy that literally
while still being able to post corrections at all is to never invent a second ledger-write path —
reuse the one that already exists, already has Trigger 1-6 protection, and is already proven
correct by its own extensive test suite.
**Date:** 2026-07-21

### Bank Reconciliation matching: four ambiguities resolved by the founder, not guessed

**Decision:** (1) Multiple equally-good exact-tolerance candidates for one statement line become
`AMBIGUOUS`, never auto-chosen. (2) "Reference" in Architecture §12.2 means an external bank-side
reference (transaction id, cheque number, EFT reference) — never N-FOS's own internal
`JournalEntry.referenceNumber`, which no bank ever echoes back — and is skipped entirely wherever
absent (no internal field to compare against exists today, so in practice this comparison is
always skipped; documented rather than silently worked around). (3) Wrong Amount corrections use
the identical reverse-then-repost mechanism as Wrong Date, never an in-place edit. (4) "Two
internal entries match one statement line" is a reversal _candidate_ (`DUPLICATE_CANDIDATE`,
founder picks which one to reverse); "one internal entry matches two statement lines" is a
`STATEMENT_ANOMALY` (manual investigation only, no automatic action of any kind, ever).
**Reason:** Architecture §12.2's table left these four cases underspecified in ways that mattered —
a wrong guess here would have meant either an incorrect auto-match (hiding a real discrepancy) or
an invented data model comparison with nothing behind it. Reported all four before writing the
matching engine; founder resolved each explicitly (2026-07-21).
**Date:** 2026-07-21

### Bank statement Debit/Credit columns are the reverse of N-FOS's own ledger convention — caught by the parser's own test, not assumed

**Decision:** `lib/statement-parser.ts`'s debit/credit-column mode computes `credit − debit`, not
`debit − credit`.
**Reason:** Standard bank-statement terminology labels a deposit (money added, inflow) as
"Credit" and a withdrawal (money removed, outflow) as "Debit" — the opposite of N-FOS's own
debit-increases-an-asset ledger convention, where a Money Account's own balance is
debit-positive. Writing this the "obvious" way first (mirroring the ledger convention) produced
a real, caught bug: a realistic Deposit/Withdrawal-labeled test fixture failed with the sign
inverted. Fixed before this ever reached a real statement.
**Date:** 2026-07-21

### Client Due (Architecture §14.1): V1 minimal scope — Engagements/Projects/Milestones/Rate Cards, RV-06/RV-07/RV-04 explicitly deferred

**Decision:** Build only `Client`, `Invoice`, `InvoiceLine`, `Receipt`. No `Engagement`, `Project`,
`Milestone`, or `RateCardVersion` tables; no RV-06 payment-behavior scoring, no RV-07 revenue
concentration alerts, no RV-04 retainer auto-drafting; no Credit Notes.
**Reason:** Research (before any code was written) found the Development Specification's own
schema sketch for §14.1 substantially larger than the roadmap item's own one-line summary. Reported
the gap rather than guessing which reading was intended; founder ruled the minimal set explicitly
in scope, everything else explicitly deferred (2026-07-23).
**Date:** 2026-07-23

### Client Due: invoices never post to the ledger — a Receipt is the only place money moves

**Decision:** Creating an Invoice writes only due-tracking metadata (no `Dr 1200 Cr Revenue`
posting). Revenue is recognized at Receipt time, via the same `Dr Money Account / Cr Revenue`
shape `recordIncome`/`recordClientPayment` already used before this module existed (now also
splitting a proportional `Cr VAT Payable` when the invoice isn't exempt).
**Reason:** Directly required by the founder's own locked 2026-07-16 rule ("the accounting
behavior underneath never changes at all" — Two-layer module architecture) plus the explicit
2026-07-23 decision that invoices and payments are separate events. This is also what makes DU-03
("overdue") and BR-10 aging meaningful at all — an invoice can genuinely sit unpaid.
**Date:** 2026-07-23

### Client Due: recording a Receipt is atomic with its journal entry — a new, narrowly-scoped ReceiptUnitOfWork, not JournalUnitOfWork widened

**Decision:** `ClientDueService.recordReceipt` opens one database transaction
(`ReceiptUnitOfWork.runSerializable`) inside which it calls
`JournalPostingService.postWithinTransaction` (newly widened onto that service's public interface)
and `ReceiptRepository.create` — both writes commit or roll back together, never two separate
calls. `JournalUnitOfWork` itself was NOT broadened to know about Receipts.
**Reason:** Founder's explicit, forceful instruction: "One action must: create the receipt, post
the journal, link journal_entry_id. Do not split these into separate workflows." Directly motivated
by this session's own Bank Reconciliation finding — `ReconciliationMatch.resultingJournalEntryId`
being set as a separate write AFTER the journal post (not atomic) was exactly the shape of bug
(orphaned/mismatched linkage) the founder is foreclosing here. `JournalUnitOfWork` stays narrowly
scoped to Journal Posting Service's own two callers (post/reverse), matching how it was
deliberately scoped at extraction (Phase 1B) — a new atomic-write shape gets a new, narrow unit of
work, not a widened shared one.
**Date:** 2026-07-23

### Client Due: flat 5% VAT, no withholding or other tax model

**Decision:** `computeVatAmount` is exactly `subtotal × 0.05`, rounded to 2dp, or zero when the
invoice is marked exempt (which then requires a mandatory reason, BR-15). No other tax computation
exists anywhere in this module.
**Reason:** Explicit founder decision (2026-07-23), resolving what would otherwise have been a
real ambiguity (BR-15's "5% VAT... founder can mark exempt with a reason" has no worked example in
the Architecture, unlike AR-09 rounding or the Two-Check Rule). A receipt's own VAT/revenue split
is proportional to the invoice's subtotal/VAT ratio (mechanical arithmetic following this rule, not
a further business-intent question) — same "scale by a factor, round to 2dp" discipline
`services/reconciliation-service/correction.ts` already established for proportional money splits.
**Date:** 2026-07-23

### Client Due: BR-05 invoice numbering gets its own dedicated counter (Trigger 8), never shared with journal entries

**Decision:** `invoice_number_counters` is a separate table from `reference_number_counters`, with
its own `assign_invoice_number()` trigger function (`INV-YYYY-NNNNNN`), mirroring Trigger 6's exact
shape (plain counter table incremented inside the same transaction as the insert, never a Postgres
SEQUENCE).
**Reason:** Explicit founder decision (2026-07-23: "Implement a dedicated gap-free sequential
invoice numbering mechanism"). Sharing one counter between journal entries and invoices would make
each series leak the other's volume into its own numbering.
**Date:** 2026-07-23

### Client Due: no gateway-fee tracking (BR-17) in this round — a Receipt records the plain net amount received

**Decision:** `Receipt.amount` is the gross/net amount actually received into the Money Account,
with no separate fee field and no third ledger line for a fee expense.
**Reason:** BR-17 ("gateway/wallet fees always post separately from principal") is a distinct
Money & Reconciliation rule the founder's 7 approved decisions never mentioned — it wasn't part of
the approved Receipts scope, and inventing a fee-posting design (which expense account, whether
founder-selected per receipt) without a decision would have been exactly the kind of undiscussed
expansion this project's process exists to avoid. Resolved conservatively (omit the feature,
matching every existing posting path's current no-fee-concept shape) rather than guessing — this is
a scope narrowing, not a scope guess, so it didn't require stopping mid-build to ask.
**Date:** 2026-07-23

### Shared Due-Tracking infrastructure: extracted BEFORE Vendor Due existed, scoped to exactly four things

**Decision:** `services/due-tracking/` (`computeDue`/`bucketForDate`/`buildAgingBuckets`),
`dto/due-tracking.ts`, and `components/due-tracking/` (`DueStatusBadge`/`DueWidget`) are the ONLY
genuinely shared pieces between Client Due and Vendor Due — due calculation, aging calculation,
the status badge, and the dashboard widget. Repositories, CRUD services, and unit-of-work classes
stay deliberately separate and mirrored (`ClientRepository`/`VendorRepository`,
`ClientDueServiceImpl`/`VendorDueServiceImpl`, `ReceiptUnitOfWork`/`PaymentUnitOfWork`), never
generalized into one shared implementation.
**Reason:** Explicit founder decision (2026-07-23: "Extract only the genuinely shared
infrastructure: Due calculation, Aging calculation, Status badge, Dashboard widget. Keep
repositories, CRUD services and UnitOfWork separate"). Client Due and Vendor Due diverge in ways a
single shared repository/service would have to special-case immediately — VAT exists only on one
side, `dueDate` is computed on one side and founder-supplied-mandatory on the other, and the
posting shape differs (REVENUE up-to-3-line vs. EXPENSE-always-2-line) — so a shared layer that
tried to cover those differences would become the kind of speculative, entity-agnostic abstraction
this codebase has previously and deliberately avoided (see Repository Layer's own "no second
consumer to justify it" reasoning, and Tags' "no color field, no attachment UI" scoping). The
extraction was done and regression-tested BEFORE any Vendor Due code existed, proving it changed
no Client Due behavior.
**Date:** 2026-07-23

### Vendor Due (Architecture §14.2): V1 minimal scope, mirroring Client Due's own scope cut

**Decision:** Build only `Vendor`, `Bill`, `BillLine`, `Payment`. No withholding-tax model, no
gateway-fee tracking (BR-17) — matching Client Due's own precedent from the previous round exactly.
**Reason:** Architecture §14.2 has no VAT rule for vendor bills at all (unlike Invoice's BR-15) and
no BR-17-equivalent decision for this module either. Rather than inventing a tax or fee model the
founder's own approved decisions never mentioned, the module was built with the same conservative,
no-invented-scope discipline Client Due's own BR-17 omission established — see "Client Due: no
gateway-fee tracking" above.
**Date:** 2026-07-23

### Vendor Due: bills use a founder-supplied due date — never a computed default term

**Decision:** `Bill.dueDate` is a mandatory, founder-supplied field on `CreateBillInput`, validated
only for internal consistency (`dueDate >= billDate`, a new guard Client Due never needed since
`Invoice.dueDate` was always `issueDate + 15 days`, BR-10). No fixed payment term exists anywhere
in this module.
**Reason:** Explicit founder decision (2026-07-23: "Bills use a founder-supplied due date. Do not
assume a default payment term.") — a real vendor bill's payment term varies per vendor/agreement in
a way Architecture §14.2 never specified a fixed rule for, unlike BR-10's explicit 15-day term for
invoices. Guessing a default (e.g. Net-30) would have been exactly the kind of undiscussed
accounting-rule invention this project's process exists to avoid.
**Date:** 2026-07-23

### Vendor Due: bills never post to the ledger — a Payment is the only place money moves

**Decision:** Creating a Bill writes only due-tracking metadata (no `Dr Expense Cr Accounts
Payable` posting at bill time). The expense is recognized at Payment time, via `Dr <category
EXPENSE account> / Cr <Money Location GL account>` — exactly 2 lines, mirroring
`recordExpense`/`recordVendorPayment`'s own existing posting shape, with no VAT line to add.
**Reason:** Explicit founder decision (2026-07-23: "Bills remain metadata only. Payments are the
only ledger-writing event"), directly extending the same reasoning Client Due's own
Invoice-never-posts decision already established (Two-layer module architecture, 2026-07-16) to
the expense side. This is also what makes a Bill's own UNPAID/PARTIALLY_PAID/PAID status and
overdue flag meaningful — a bill can genuinely sit unpaid.
**Date:** 2026-07-23

### Vendor Due: recording a Payment is atomic with its journal entry — a new PaymentUnitOfWork, not ReceiptUnitOfWork or JournalUnitOfWork widened

**Decision:** `VendorDueService.recordPayment` opens one database transaction
(`PaymentUnitOfWork.runSerializable`) inside which it calls
`JournalPostingService.postWithinTransaction` and `PaymentRepository.create` — both writes commit
or roll back together, never two separate calls. `PaymentUnitOfWork` is a small, deliberately
separate file from `ReceiptUnitOfWork`, not a generalized "receipt-or-payment" unit of work.
**Reason:** Founder's explicit instruction (2026-07-23: "Recording a payment must atomically:
create the Payment, post the Journal, link journal_entry_id"), identical in spirit to the Client
Due round's own atomic-receipt requirement — and the same round's decision 4 explicitly named
UnitOfWork classes as something to keep separate, not shared. Unlike a Receipt (always an inflow
that can never overdraw anything), a Payment is an outflow and can be genuinely rejected by Trigger
3 (the Two-Check Rule/BR-19) for insufficient funds — a real, structurally different failure mode
this new unit of work (and its own dedicated live-database atomicity test) had to account for that
`ReceiptUnitOfWork` never did.
**Date:** 2026-07-23

### Vendor Due: dual bill numbering — an internal Trigger-9 sequence AND a free-text vendor reference

**Decision:** `Bill` carries both a system-assigned `billNumber` (`BILL-YYYY-NNNNNN`, Trigger 9,
mirroring Trigger 8's exact "plain counter table, incremented inside the same insert transaction,
never a Postgres SEQUENCE" shape) and an optional, free-text `vendorReferenceNumber` — the vendor's
own invoice/reference number exactly as printed on their bill, never validated or parsed.
**Reason:** Explicit founder decision (2026-07-23: "Implement both: Internal gap-free
BILL-YYYY-NNNNNN numbering. External vendor invoice/reference number.") — N-FOS needs its own
gap-free internal sequence for referencing (matching Invoice's BR-05 precedent), but a founder
needs to be able to find "the bill that matches invoice #INV-9922 from Acme" without transcribing
N-FOS's own number onto a physical/PDF bill.
**Date:** 2026-07-23

### Company Asset Register (Architecture §13): V1 minimal scope — Register/Acquisition/Disposal/Status/Classification/Tags/Search; depreciation entirely deferred

**Decision:** Build `Asset` (Register, Acquisition, Disposal, Status, Classification, Tag support,
Search) only. Do not build: depreciation schedules, a scheduler, auto-posting, or accumulated
depreciation — none of AS-04's machinery exists anywhere in this shipment.
**Reason:** Research (before any code was written) found no scheduler/cron infrastructure anywhere
in the codebase for AS-04's "auto-post," and the Development Specification itself places
depreciation in Phase 4, not Phase 2. Founder's explicit decision (2026-07-27), matching the same
conservative no-invented-scope discipline Client Due's BR-17 omission and Vendor Due's own scope
cut already established.
**Date:** 2026-07-27

### Company Asset Register: Asset Register becomes the canonical workflow — the standalone Asset Conversion workflow is fully removed, not hidden

**Decision:** Creating an asset atomically creates the Asset Register row, posts the
`ASSET_CONVERSION` journal entry, and links `acquisitionJournalEntryId` — one service method
(`AssetRegisterService.acquireAsset`), one unit of work. The old standalone
`recordAssetConversion` (Transaction Engine method, `POST /journal/asset-conversion` route, and the
frontend's `AssetConversionForm` picker entry) was deleted outright across ~12 backend/frontend
files, not merely hidden behind a flag or left as an unreachable escape hatch.
**Reason:** Founder's explicit instruction: "The old standalone Asset Conversion workflow should
be hidden or deprecated so ledger and register cannot diverge." A reachable second path to the
same posting shape is exactly the kind of divergence risk the instruction was foreclosing —
interpreted as full removal, consistent with this codebase's standing "no backwards-compatibility
hacks — if unused, delete it completely" convention rather than a hidden-but-reachable shortcut.
**Date:** 2026-07-27

### Company Asset Register: disposal accounting — gain/loss = proceeds − cost, separate Gain/Loss accounts, zero-amount lines never written

**Decision:** `disposeAsset` computes `gainLoss = disposalProceeds − asset.cost` (valid because
depreciation is deferred, so net book value always equals original cost) and posts a 2- or 3-line
`ASSET_DISPOSAL` entry: a gain credits `7100 Gain on Asset Disposal`, a loss debits `6800 Loss on
Asset Disposal`, and an exact break-even omits the gain/loss line entirely. When
`disposalProceeds` is exactly zero, the money line is omitted too, producing a pure `Dr Loss / Cr
Fixed Assets` write-off — no journal line is ever written for a zero amount.
**Reason:** Founder's explicit decision (2026-07-27): "Create separate accounts for: Gain on Asset
Disposal, Loss on Asset Disposal. Do not use a single netting account." The zero-amount-line
omission follows the same "never write a zero-amount ledger line" discipline every other posting
path in this codebase already follows (e.g. an exempt invoice's omitted VAT line).
**Date:** 2026-07-27

### Company Asset Register: Gain and Loss accounts are opposite account types to satisfy the debit-normal rule

**Decision:** `6800 Loss on Asset Disposal` is type EXPENSE (debit-normal); `7100 Gain on Asset
Disposal` is type OTHER (credit-normal, matching the existing `7300 Interest Income` precedent for
non-operating gains). Not both EXPENSE, not both OTHER.
**Reason:** `BalanceEngine.isDebitNormal` treats only ASSET and EXPENSE as debit-normal — everything
else (LIABILITY, EQUITY, REVENUE, OTHER) is credit-normal. A Loss must be debited to increase it
(EXPENSE), a Gain must be credited to increase it (OTHER); typing both the same way would have
inverted one of their displayed signs.
**Date:** 2026-07-27

### Company Asset Register: category is metadata only — every asset still posts to 1500 Fixed Assets

**Decision:** `AssetCategory` (Equipment, Furniture, Electronics, Vehicle, Other) has zero effect on
posting — every acquisition still debits the single `1500 Fixed Assets` account regardless of
category, proven directly by a dedicated test.
**Reason:** Founder's explicit decision (2026-07-27): "Category is metadata only. Everything
continues posting to 1500 Fixed Assets." No category-specific GL account exists or was invented.
**Date:** 2026-07-27

### Migration mechanics: `ALTER TYPE ... ADD VALUE` has no rollback in Postgres — the enum must be renamed, recreated, and swapped

**Decision:** Adding `ASSET_DISPOSAL` to the existing `JournalEntryType` enum (the first migration
in this project to add a value to an already-live enum, rather than create a brand-new one) required
a hand-written `rollback.sql` that renames the enum to `_old`, recreates it with the original
14-value list, runs `ALTER TABLE journal_entries ALTER COLUMN entry_type TYPE ... USING
(entry_type::text::"JournalEntryType")`, then drops the renamed original.
**Reason:** Postgres has no `ALTER TYPE ... DROP VALUE`, so a straight reversal is impossible.
This rename-recreate-swap sequence is the standard, verified workaround — proven correct by a full
apply → rollback → reapply cycle against the disposable scratch database (`npm run
verify:rollback`), and only succeeds if no row currently holds the value being removed, exactly as
that drill's own scratch-database, never-touch-the-real-database design already guarantees.
Recorded here as a new precedent for any future migration that extends rather than adds an enum.
**Date:** 2026-07-27

### Profit & Loss Report (Architecture §26): V1 scope — overall P&L and service-line classification only, computed independent of the Profit/Loss Allocation sweep

**Decision:** The report is computed directly from Revenue/Expense/Other account movements for the
selected period — never from Profit Share balances, `3900 P&L Summary (Clearing)`, or the
Profit/Loss Allocation sweep mechanism. "P&L by Client" is deferred; V1 covers overall P&L plus
GL-account ("service line") classification only. Trend charts and YoY comparison are deferred, and
no charting library is introduced — V1 ships a single-period report with CSV export and Print only.
The default period is the current calendar month; any custom period is selectable.
**Reason:** Founder's explicit decisions (2026-07-27), resolving the research report's central
finding that Architecture §7.3's "real-time, continuous" sweep has no caller anywhere in the live
system (see the next entry) — a P&L tied to that mechanism would have been visibly wrong the moment
it shipped. "By Client" would require a schema change (`JournalLine` has no `clientId`) and only
covers Client-Due-sourced revenue, not `recordIncome` revenue — deferred rather than half-built.
Trend/YoY would introduce this codebase's first charting dependency, a materially larger scope than
every other report shipped so far.
**Date:** 2026-07-27

### Discovery: the Profit/Loss Allocation sweep (Architecture §7.3) has never been wired into the live posting path — logged, not silently fixed

**Decision:** Research for the Profit & Loss Report traced every caller of
`EquityEngine.allocateProfitOrLoss` and found none outside its own test suite — not in
`recordExpense`/`recordIncome`, not in any event subscriber, not behind any route. The method is
fully built and unit-tested in isolation but is dead code in production: no revenue or expense
posting today ever triggers it. This was reported to the founder rather than silently worked around
or silently fixed; the founder's ruling (see the entry above) was to build the P&L Report
completely independent of the sweep, leaving the sweep itself deferred rather than expanding this
roadmap item's scope to wire it up.
**Reason:** Matches this project's standing research discipline — a real gap between the
Architecture's description and the live system must be surfaced, not assumed away or silently
patched as an unplanned expansion of an unrelated roadmap item (the same discipline that surfaced
BR-04/BR-07 during Bank Reconciliation and MFA's own SEC-02 gap during the 2026-07-19 documentation
reconciliation). Consequence for any future reader: Profit Share balances and the Dashboard's
Founder Equity widget do **not** currently reflect real P&L activity — they only move when
`allocateProfitOrLoss` is invoked directly (currently only in tests). Wiring the sweep up remains
unscoped, available for a future roadmap item.
**Date:** 2026-07-27

### Profit & Loss Report: structure is Revenue / Expenses / Operating Profit / Other Income / Other Expense / Net Profit, with OTHER accounts bucketed dynamically by their own period sign

**Decision:** `getProfitAndLoss` unconditionally excludes `3900 P&L Summary (Clearing)` from every
section, regardless of its balance. Every other OTHER-type account (e.g. `7100 Gain on Asset
Disposal`, `7300 Interest Income`) is bucketed into Other Income when its period movement is
positive (its own normal, credit-normal position) or Other Expense when negative — the same
"abnormal but valid position" convention `getTrialBalance` already uses for any account type,
applied per-period instead of since-inception. There is no hardcoded list of which OTHER accounts
are "income-flavored" vs. "expense-flavored."
**Reason:** Founder's explicit structure decision (2026-07-27): Revenue, Expenses, Operating
Profit, Other Income, Other Expense, Net Profit/Loss, with `3900` never included. The dynamic
sign-based bucketing (rather than a maintained classification list) was an engineering choice
consistent with this codebase's own established preference for deriving classification from
existing account-type conventions over inventing a new lookup table (see Trial Balance's own
identical convention) — it also means a future OTHER-type account (there are currently only two)
is classified correctly with zero code changes.
**Date:** 2026-07-27

### Profit & Loss Report: the Dashboard "This Month" widget calls the identical report endpoint, never a second calculation

**Decision:** `ThisMonthPnlWidget` is rendered from the exact same `ProfitAndLossDto` the full
report page renders, fetched via the identical `useProfitAndLoss(startDate, endDate)` hook and
`GET /reports/profit-and-loss` endpoint — just called with the current month's start-to-today range
(a new shared `lib/current-month.ts`, used by both the widget and the report page's own default).
No new backend route, no second Revenue/Expense classification implementation exists anywhere.
**Reason:** Founder's explicit instruction: "Reuse the exact same calculation as the report. Do not
duplicate business logic." Matches this codebase's established pattern of a Dashboard widget being
a narrower VIEW over an existing read, never an independent calculation (Architecture DW-02, "no
widget introduces new data").
**Date:** 2026-07-27

### Subscriptions & Renewals Register (Architecture §15): Vendor is optional, reminder is V1 in-app only, reminder window is a new Policy, the Register is the sole canonical workflow, cycle is a fixed enum, no status enum, renewal history is mandatory

**Decision:** Founder resolved seven open questions from the research report explicitly (2026-07-30):
(1) Vendor integration is in scope but `vendorId` is optional — a subscription may exist with or
without a linked Vendor. (2) The reminder is V1 in-app only: Dashboard widget + Subscription
Register highlighting; no Email, Push, or SMS. (3) The reminder window is a new Policy key,
`subscription_reminder_window_days`, default 14. (4) The Subscription Register becomes the
canonical workflow — the old free-text Subscription Payment Journal Workspace flow is
hidden/deprecated, and renewals must always occur through the Register. (5) Subscription cycles
are Monthly, Quarterly, Yearly — a fixed enum. (6) No status enum is added; archive state uses
`archivedAt`, and "Lapsed" is computed from `nextRenewalDate` at runtime. (7) Renewal history is
maintained — each renewal creates a history record linked to its journal entry.
**Reason:** Founder's explicit decisions, resolving the four ambiguities the research report
flagged before any implementation began.
**Date:** 2026-07-30

### Subscriptions: the old free-text Subscription Payment workflow is fully removed, not hidden — mirroring Asset Register's own precedent, not Vendor/Client Payment's

**Decision:** `recordSubscriptionPayment` (the Transaction Engine wrapper defaulting to `6200
Tooling & Subscriptions` and delegating to `recordExpense`) was removed outright — backend
service/schema/route, frontend SDK/hook/form/test, and the `'subscription-payment'` entry in
`POSTABLE_ENTRY_TYPES` — the same full-removal treatment Asset Register gave
`recordAssetConversion`. This is a real, deliberately-flagged mixed precedent: `recordVendorPayment`
and `recordClientPayment` (the structurally identical sibling wrappers) were NOT removed when
Vendor Due/Client Due shipped, and remain live, generic journal-posting-form entries today.
**Reason:** Founder decision 4 (above) explicitly said the Subscription Register "becomes the
canonical workflow" and the old flow "should be hidden/deprecated" — interpreted as full removal
per the founder's own resolution toward the Asset Register pattern specifically for Subscriptions,
not a generalized rule that every future registered-entity module must remove its free-text
predecessor. Recorded here so a future reader does not assume this is settled precedent for
Vendor/Client Payment too.
**Date:** 2026-07-30

### Subscriptions: renewal date always advances from the subscription's own prior `nextRenewalDate`, never from "today"

**Decision:** `markRenewed` computes `newNextRenewalDate = addCycle(subscription.nextRenewalDate,
subscription.cycle)` — always from the subscription's own stored value, never from the current
date. `addCycle` clamps to the target month's own last day rather than rolling into the next month
(Jan 31 + 1 month = Feb 28, never Mar 3).
**Reason:** Engineering judgment call (not founder-specified in this exact form, consistent with
this project's standing allowance for reasonable implementation decisions that don't require
stopping): a late renewal must never drag the anniversary date forward, or a founder who renews a
few days late would permanently shift every future renewal date later too. Month-end clamping
avoids the well-known "Jan 31 plus a month" date-arithmetic bug.
**Date:** 2026-07-30

### Subscriptions: no scheduler/notification infrastructure was built — "Mark as Renewed" is always founder-initiated, and the reminder is a passive highlight, never a push

**Decision:** No cron/scheduler exists anywhere in this codebase (confirmed by research — only a
code comment in `event-platform.ts` naming "email, push, webhooks" as hypothetical future
subscribers). SUB-02's reminder is a live, computed highlight (Dashboard widget + Subscription
Register), never an actual notification; SUB-03's renewal is explicitly founder-initiated via a
one-tap action, never a scheduled job. No scheduler was built or stubbed for this round.
**Reason:** Directly follows founder decision 2 (in-app only, no Email/Push/SMS) — building a
scheduler for a notification channel that was explicitly ruled out would have been unscoped work.
**Date:** 2026-07-30

### Discovery and fix: `postWithinTransaction` never maps database errors on its own — any service composing its own unit-of-work around it must map errors itself, or a BR-19 rejection surfaces as a generic 500 instead of 422

**Decision:** `JournalPostingServiceImpl.postWithinTransaction()` deliberately never maps a raw
Postgres/Prisma error into a typed `AppError` — only `post()`/`reverse()` do that, by wrapping
their own `unitOfWork.runSerializable(...)` call in `try/catch` and calling the (now exported)
`rethrowKnownOrMapDatabaseError`. `SubscriptionServiceImpl.markRenewed` composes its own
`SubscriptionUnitOfWork` around `postWithinTransaction` directly, so it must do this same mapping
itself — found missing during this round's own live/integration testing (a BR-19-rejected renewal
returned HTTP 500 `INTERNAL_ERROR` instead of 422 `INTEGRITY_RULE_VIOLATION`), fixed by wrapping
`markRenewed`'s `runSerializable` call the same way `post()`/`reverse()` already do.
**Reason:** This is a genuine, pre-existing implementation bug, not an accounting ambiguity — per
the founder's standing instruction ("stop only if another accounting ambiguity appears"), it was
self-fixed rather than escalated. The identical gap was found, still unfixed, in
`VendorDueServiceImpl.recordPayment` — masked there because its own atomicity test only pattern-
matched the raw error's message text, never asserted the HTTP status code — and is very likely
present in Client Due's and Asset Register's equivalent atomic writes too. Fixing those is flagged
as a separate follow-up task rather than folded into this round, since Vendor Due/Client Due/Asset
Register are already-shipped modules outside Subscriptions' own roadmap item.
**Date:** 2026-07-31

### Client Management & Business Operations: Deal↔Invoice↔Receipt data-model shape and Client profile schema expansion locked, resolving the 2026-07-31 research report's open architectural questions

**Decision:** Founder resolved every open modeling question the 2026-08-09 research report raised,
explicitly (2026-08-09):
(1) **Deal↔Invoice relationship:** `One Client → Many Deals → Many Invoices`, with `Invoice`
belonging to exactly one `Deal`. `Deal` is the business agreement/project (deliverables, features,
contract value, dates, payment terms, notes, status Draft/Active/Completed/Cancelled); `Invoice`
remains the billing document under it (itemized breakdown, VAT, dates). `Deal` and `Invoice` are
never merged into one entity, and `Deal` and `Invoice` are structurally separate, mirroring the
existing Vendor↔Bill sibling-module discipline rather than inventing a new pattern.
(2) **Payments stay on `Receipt`/`Invoice`**, not on `Deal` — a `Deal`'s outstanding is a rollup of
its Invoices' outstanding, never a parallel figure. No separate "installment" model is created; the
existing `Receipt` (already supporting unlimited partial payments per Invoice, per
`nfos-client-management-business-ops-decisions` research) is extended with exactly two new optional
fields — `method` (payment method) and `note` — nothing else.
(3) **Client model expansion:** `companyName`, `phone`, `email`, `address`, a profile/company logo
reference, and `notes` are added to the existing `Client` model (today only `name` +
free-text `contactInfo`). No new Client-adjacent entity is created for these — they are columns on
the existing table, per this project's own preference (see Tags' `entityType` string, Subscriptions'
`nextRenewalDate`) for extending an existing row over adding a satellite table when the data is
1:1 with the parent.
(4) **Client History is a scoped view, not a new ledger.** Architecture §27/TL-01 ("Timeline is a
live rendering of the ledger + audit log, never a second data store") stays intact and unmodified.
A separate, Client-profile-scoped Activity/History view is built instead, sourced from the existing
domain-event catalog (`client.created`/`invoice.created`/`client.receiptRecorded`, etc. — already
published, currently consumed only by the audit hash-chain) plus new event types for Deal
lifecycle and client notes, added to that same catalog — never a second global Timeline, never a
notification/reminder engine (mirroring the Subscriptions precedent: SUB-02's reminder is a passive
computed highlight, not a push).
(5) **Search is scoped, not universal.** A single Client search (by id/name/companyName/phone/email)
is added; this is not a precedent for a general application-wide search feature.
(6) **Office Expense Register is its own new model** (`date`, `category`, `description`, `amount`,
`moneyAccountId`, `responsiblePerson`, optional `note`, mandatory `journalEntryId`), posting through
the existing Transaction Engine's `recordExpense` exactly as every other registered-entity module
already does (Asset Register, Subscriptions) — never a second ledger, never a duplicated posting
path. No file/receipt upload for V1 (see next entry).
**Reason:** Directly resolves the ambiguities the research report explicitly could not resolve on
its own — the Deal-vs-Invoice shape, the Office Expense Register's module-vs-wrapper question, and
the Timeline/TL-01 conflict the research flagged in area 5 (see the reconciliation report in this
project's session history and `nfos-client-management-business-ops-decisions` memory). The `Deal →
Invoice` (not `Deal ⊃ Invoice` merged, not `Invoice ⊃ Deal`) shape was chosen because it mirrors the
already-proven Vendor↔Bill sibling pattern this codebase already knows how to build correctly
(own repository, own UnitOfWork, own numbering counter), keeping the relationship "simple and
future-proof" per the founder's own wording, rather than inventing a new architectural shape for
this one module.
**Date:** 2026-08-09

### Client Management & Business Operations: scope discipline — what is built now vs. explicitly deferred, and which existing infrastructure must be reused rather than duplicated

**Decision:** Founder locked an explicit Build-now / Defer split (2026-08-09), governed by
[[feedback-nfos-v1-simplicity-philosophy]] and the standing "Do NOT implement all nine requirements
as nine giant features" instruction:
**Build now:** Client profile expansion, Deal/Contract, Deal→Invoice relationship, Receipt
`method`/`note` + payment-percentage display, Client outstanding-balance summary (aggregated across
a client's invoices), a Client Activity/History view (per the entry above), Client search, a simple
Office Expense Register (no attachments), one reusable branding/logo component applied consistently
across Login/App Shell/Dashboard/Reports/Client pages/Invoice print view, and a professional
print-ready Invoice layout (browser print only — see below).
**Explicitly deferred, remaining future roadmap items, not folded into this module:** Documents/
attachments of any kind (no file-upload system, no image storage, no attachment table — Documents
Vault, roadmap item 13, owns this entirely; the Client profile may show a placeholder
"Documents — coming later" section but implements no storage); actual downloadable PDF generation
(no Puppeteer/pdfkit/jsPDF introduced for this module — Phase 1 invoice presentation uses the
existing `window.print()` infrastructure only, exactly as every current report page already does;
real PDF export waits for the Export/Accountant Pack item's own shared PDF-library decision, item
15, so the choice is made once, not twice); Excel/`.xlsx` generation (existing CSV export,
`lib/csv-export.ts`, continues to be used where appropriate; the future Export/Accountant Pack item
owns the shared `.xlsx` infrastructure); reminders/notifications beyond the existing passive-highlight
pattern (no scheduler, mirroring the Subscriptions precedent above); any workflow/approval system,
background worker, AI feature, or general-purpose/enterprise CRM functionality.
**Required reuse, not optional:** the Journal/Transaction Engine is the only path an Office Expense
posts through (no second accounting ledger); `EntityTagPicker` (already built, currently consumed
only by Asset Detail) is the Tags mechanism for Client profiles, not a new tagging UI; the existing
`window.print()` + Tailwind `print:` variant infrastructure is the printable-invoice mechanism;
`lib/csv-export.ts` remains the export mechanism until Export/Accountant Pack supersedes it.
**UI/UX requirement, binding on this module specifically:** white/cream, large readable typography,
generous whitespace, simple cards, one primary action per screen, secondary actions as outline/ghost,
minimal forms, no charts, no complex dashboards, no excessive tabs — the explicit test is that a
founder must be able to go Find Client → Open Client → See Deal → See Invoice → See Paid/Due →
Record Payment without needing to understand accounting terminology. This is a restatement and
module-specific sharpening of [[feedback-nfos-ui-simple-first]], not a new UI rule.
**Reason:** Founder's explicit instruction (2026-08-09): "Make Client Management useful for a real
agency/business without turning N-FOS into a complicated ERP/CRM. Keep it simple first, complete
first, extensible later." Every deferred item above is deferred specifically because it is either
already a separate, sequenced roadmap item (Documents Vault, Export/Accountant Pack) that would
otherwise have its infrastructure decision made twice, or because it falls outside this project's
locked V1 simplicity philosophy (scheduler/notification/AI/enterprise-CRM features are excluded by
[[feedback-nfos-v1-simplicity-philosophy]] project-wide, not specifically for this module).
**Date:** 2026-08-09

### Client Management & Business Operations: implementation-time engineering decisions, resolved without stopping (2026-08-09)

**Decision:** Four small implementation-level questions the approved plan left open were resolved
directly, per the founder's own instruction ("resolve remaining open questions only if they don't
change the schema, business rules, or scope"):
(1) **Deal has no reference-number counter/trigger** — the founder's decision text never asked for
one, unlike Invoice (BR-05)/Bill, so none was built; a human-readable Deal number can be added
later without disturbing this shape if ever requested.
(2) **Deal deliverables/included features/payment terms are plain free-text fields, not a
structured child table** — the plan's own draft floated a `DealDeliverable[]` child table mirroring
`InvoiceLine`; building it went with simplicity instead, since the itemized qty/unit-price/total
structure a professional invoice actually needs already lives on `InvoiceLine` (extended this
round), so a second, redundant editing surface for the same data was skipped.
(3) **`Invoice.dealId` is nullable at the DB level, mandatory at the service level** — nullable
only for backward compatibility with any pre-existing invoice row; `ClientDueServiceImpl
.createInvoice` requires and validates it for every new invoice (deal must exist, belong to the
same client, and not be archived).
(4) **Client Activity/History is fully live-derived, never persisted** — `getClientActivity`
computes the entire feed on every read from Deal/Invoice/Receipt/Client timestamps already in the
database (no new event-log table, no subscriber). This is a stronger reading of the locked
decision's own "never a second data store" line than a persisted-but-scoped event log would have
been, and needed two small additive fields to work: `Client.notesUpdatedAt` (the only "history" a
single overwritable notes field can honestly offer) and `Deal.completedAt` (stamped exactly once,
mirroring `archivedAt`'s existing convention).
**Reason:** None of the four change the locked architecture, a business rule, or the approved
scope — they are the class of implementation detail the founder's own instruction authorized
resolving without stopping. Recorded here so a future reader knows these were deliberate, not
oversights.
**Date:** 2026-08-09

### Discovery and fix: Client Activity ordering used `Receipt.receivedDate` (date-only) instead of `Receipt.createdAt` (real timestamp), sorting same-day payments before the Deal/Invoice that created them

**Decision:** `getClientActivity` originally stamped and sorted `PAYMENT_RECEIVED`/`INVOICE_PAID`
entries by `Receipt.receivedDate` — a `@db.Date` field with no time component, always midnight.
Mixed into the same "newest first" sort as `Deal.createdAt`/`Invoice.createdAt` (full
`Timestamptz(3)` precision), a same-day receipt's midnight timestamp always lost to that same day's
actual-clock-time creation events, so live verification showed "Invoice created" ranked above "Deal
created" and both payments ranked below the deal/invoice they followed. Fixed by sorting and
stamping `PAYMENT_RECEIVED`/`INVOICE_PAID` by `Receipt.createdAt` instead — the accounting date
(`receivedDate`) stays exactly as-is for every financial calculation (due/aging/VAT-split
unaffected), this fix only changes which timestamp narrates the activity feed's own event order.
**Reason:** A genuine, live-verification-only-catchable bug (unit tests with synthetic, pre-set
timestamps never exercise same-day ordering the way a real multi-step browser session does) — self-
fixed rather than escalated, matching this project's standing "engineering bug, not an accounting
ambiguity" rule (see the `postWithinTransaction` error-mapping precedent, 2026-07-31).
**Date:** 2026-08-09

### Discovery and fix: Client Activity summary strings double-prefixed their own type label

**Decision:** The frontend originally rendered `${ACTIVITY_LABEL[item.type]}: ${item.summary}`, but
`getClientActivity`'s own `summary` values already included the same descriptive prefix (e.g.
`"Deal created: Website Rebuild"`), producing `"Deal created: Deal created: Website Rebuild"` on
screen. Fixed by deleting the frontend's `ACTIVITY_LABEL` map entirely and rendering `item.summary`
verbatim — `summary` is documented as the complete, human-readable sentence for that activity item,
so a separate frontend label was always redundant with it, not a second source of truth to keep in
sync.
**Reason:** Found during live verification (browser session), not caught by unit tests because the
component test's own fixture summary strings happened to already read correctly in isolation. Self-
fixed as a plain rendering bug.
**Date:** 2026-08-09

### Budgets (Architecture §16): one row per category+calendar-month, a single combined Register/Budget-vs-Actual page, fixed 90%/100% thresholds — a nudge, never a block

**Decision:** Founder resolved three ambiguities from the research report, adopting this agent's
own recommendation for each (2026-08-10): (1) Budget period — one `Budget` row per EXPENSE category
per calendar month; no recurring budgets, no automatic copy-forward, no templates — a founder
re-creates each month's limit explicitly. (2) UI — a single `/budgets` page serves as both the
Register and the Budget-vs-Actual view (Category, Budget amount, Used, Remaining, Used %, a simple
visual progress indicator, and status at the 90%/100% thresholds); no separate report page. (3)
Alerts — 90% (WARNING) and 100%+ (EXCEEDED) are fixed constants, not a configurable Policy; a
Budget never blocks or interferes with an expense posting (EX-07: "nudge, don't block") and no
email/push/notification/scheduler/background worker exists anywhere in this feature. Explicitly not
built: a Dashboard Budget widget, AI Insights integration (BUD-05's AI-feed half, already covered by
AI-02's Future Version deferral), recurring/auto-copy budgets, budget templates, configurable
thresholds, and a new reusable Design System progress-bar component (the progress indicator is a
plain inline `<div>`, private to `BudgetTable`, not promoted to `components/ui`).
**Reason:** Founder's explicit decisions, adopting this agent's recommendations from the research
report to keep the module to the minimum useful version per the standing V1 simplicity philosophy.
**Date:** 2026-08-10

### Budgets: `used`/`remaining`/`usedPercentage`/`status` are never stored — always computed live via `BalanceEngine.getAccountMovementForPeriod`, the same primitive the Profit & Loss Report already relies on

**Decision:** `BudgetServiceImpl` stores only `categoryAccountId`, `month`, and `amount`. On every
read, it calls `BalanceEngine.getAccountMovementForPeriod(categoryAccountId, monthStart, monthEnd)`
— the exact primitive the Profit & Loss Report (Architecture §26) already uses for bounded-period
account movement — clamps a negative result to zero (a correcting credit within the period should
never show as "negative spend"), then derives `remaining`, `usedPercentage`, and `status`
(`OK`/`WARNING`/`EXCEEDED` at the fixed 90/100 thresholds) purely from that. No new balance
primitive was written. `Budget` create validates the category resolves to a real, EXPENSE-typed
Chart of Accounts entry and rejects a duplicate ACTIVE budget for the same category+month
(service-layer validation, this project's standing preference over a DB uniqueness constraint for
this class of rule — an archived budget for the same category+month is not a conflict, letting a
founder correct a mistaken entry without a DB-level workaround). `budget.created`/`budget.updated`/
`budget.archived` were added to the Event Catalog and the Audit Trail chain subscriber's allowlist,
matching every prior founder-caused-action module (Deal, Office Expense, Subscriptions) — a Budget
posts no journal entry of its own, so unlike those there is no `journal.posted` republish alongside
it.
**Reason:** DU-02-style "always derived live, never stored" convention, applied consistently with
every other computed financial figure in this codebase (`InvoiceDue`, the P&L Report, Asset Register
depreciation-adjacent figures). Reusing `getAccountMovementForPeriod` instead of a bespoke query
keeps exactly one implementation of "an account's movement over a bounded period" in the codebase.
**Date:** 2026-08-10

### Tax/VAT Tracking (Architecture M14): V1 scope is one read-only VAT Summary report — Corporate Tax Provision, VAT scope expansion, and VAT remittance all explicitly deferred

**Decision:** Following the research report's five flagged ambiguities, founder locked the
narrowest of the options presented (2026-08-10): (1) **Corporate Tax Provision — deferred
entirely**, not built this round; no tax rate, timing, formula, or automation invented; the seeded
`2400 Corporate Tax Provision` account stays untouched, to be revisited only after explicit founder/
accountant confirmation of the actual computation rules. (2) **VAT scope stays Client-Invoice-only**
— the existing flat-5%-with-exemption rule (2026-07-23) is reused exactly as-is; VAT is NOT
expanded to Vendor Bills, Office Expenses, Assets, or Subscriptions, and no configurable/multi-rate
tax engine was built, despite the roadmap item's own "category-driven classification" wording
originally suggesting a broader scope. (3) **VAT Summary report — minimal definition**: a chosen
date range, VAT collected in that period, the current `2300 VAT Payable` balance, nothing else — no
month-by-month breakdown, no NBR filing shape, no additional tax classifications. (4) **VAT
remittance — deferred**; no workflow exists for VAT Payable ever being paid out to the tax
authority (no debit to `2300` anywhere in this codebase), and none was added.
**Reason:** Founder's explicit decisions, closing the roadmap item's only genuinely-undefined gap
(the report) while refusing to invent any Bangladesh-specific tax rule the project's own documents
don't define — directly honoring the roadmap item's own risk note ("tax correctness has real
compliance consequences... recommend an explicit founder/accountant confirmation... a genuine
stop-condition") for everything beyond the report.
**Date:** 2026-08-10

### Tax/VAT Tracking: VAT Summary reuses `getAccountMovementForPeriod`/`getAccountBalance` against `2300 VAT Payable` — no new balance primitive, no schema change

**Decision:** `ReportServiceImpl.getVatSummary(startDate, endDate)` resolves the fixed,
seed-guaranteed `2300 VAT Payable` account (`getByCodeOrThrow`, mirroring `PL_CLEARING_ACCOUNT_CODE`'s
own local-constant pattern in the same file) and returns two figures: `vatCollected` — that
account's period movement via `BalanceEngine.getAccountMovementForPeriod`, the exact primitive the
P&L Report already uses — and `vatPayableBalance` — that account's current since-inception balance
via `BalanceEngine.getAccountBalance`, the exact primitive the Trial Balance already uses. No
migration, no new posting logic; the route/DTO/frontend page follow the Profit & Loss Report's own
structure line-for-line (date-range inputs, CSV export, print, `StatCard`s for the two figures).
**Reason:** DU-02/Architecture §31 "reports are always live derivations, never their own source of
truth" — this report exists entirely by composing two already-proven Balance Engine primitives, the
same discipline Budgets just established for its own live-computed figures.
**Date:** 2026-08-10

### Discovery and fix: the Budgets round's own test fake for `BalanceEngine` was missing `getMoneyAccountBalance`, invisible to `vitest run` but caught by `tsc`

**Decision:** `test/services/budget-service/budget.service.test.ts`'s `fakeBalances()` helper
(written during the Budgets round, 2026-08-10) stubbed every `BalanceEngine` method except
`getMoneyAccountBalance`, which the interface has always required. Vitest's own type-checking is
lenient enough that the test suite ran and passed 18/18 despite the missing property; `npm run
typecheck` (a separate `tsc -p tsconfig.test.json --noEmit` step) failed on it. Fixed by adding the
missing `getMoneyAccountBalance: vi.fn()` stub.
**Reason:** Found while running this round's own regression typecheck before starting VAT Summary
work — a reminder that `vitest run` alone does not substitute for `npm run typecheck` on test files,
even though both commands are part of this project's standard verification pipeline. Self-fixed as a
one-line test-fixture correction, unrelated to this round's own feature code.
**Date:** 2026-08-10

### Documents Vault (Architecture §23): local disk storage, a strict allowlist, no unclassified inbox, no version-history UI yet

**Decision:** Founder locked the simplest of the options the research report presented (2026-08-10):
(1) **Storage** — local disk only, an app-controlled directory (`DOCUMENTS_STORAGE_DIR`, default
`storage/documents`, gitignored); no S3/AWS/Cloudinary dependency. (2) **File limits** — 10 MB
maximum; a strict allowlist (PDF, JPG/JPEG, PNG, WEBP, DOC/DOCX, XLS/XLSX, CSV), both extension and
declared MIME type validated together, so a `.exe` renamed to `.pdf` is rejected exactly as reliably
as an unrenamed one — this alone already rejects every explicitly-named dangerous type (`.exe`,
`.bat`, `.cmd`, `.sh`, `.js`) with no separate blocklist needed. (3) **Upload method** — drag-and-drop
and click-to-browse only; no email-in, no mobile camera capture (both DM-03 ingestion methods
deferred). (4) **No unclassified-uploads inbox** (DM-02's other half) — every upload must select its
linked record up front; the flow is strictly "Select Record → Upload → Saved." (5) **Versioning** —
DM-04's `fileChecksum`/`versionOfDocumentId` fields are stored on every row (so a future
version-history UI needs no migration), but no UI writes `versionOfDocumentId` yet and no
version-history screen was built; replacing a document today means archive-the-old, upload-a-new,
exactly like every other DL-01 soft-delete flow in this app. (6) **Entities** — UI integration ships
for Client, Deal, Invoice, Vendor, Bill, Office Expense, and Asset; Journal Entry gets no UI this
round (the backend is fully entity-agnostic, so this is a UI-only scope cut, not a schema
limitation). (7) **Security** — the existing `requireFounder` gate only, no new permission model
(Architecture SEC-01: two founders, identical full access); the physical storage path is never
returned by any endpoint — `/documents/:id/download` is the only way a founder ever reaches the
bytes.
**Reason:** Founder's explicit decisions, adopting this agent's own recommendation for each ambiguity
the research report flagged, keeping V1 to "the simplest practical implementation" the founder asked
for rather than the roadmap item's original, broader "category-driven classification... a
tax-provision-tracker-shaped complexity" framing.
**Date:** 2026-08-10

### Documents Vault: `DocumentFileStorage` is injected, the same "fake the one I/O boundary" discipline every other service already uses

**Decision:** `DocumentServiceImpl` takes a `DocumentFileStorage` (`saveDocumentFile`/
`readDocumentFile`) as a constructor dependency, defaulting to the real `lib/document-storage.ts`
functions in production and a fake in-memory map in tests — no unit test in this codebase writes to
the real filesystem. Checksum computation (`computeChecksum`) and file-type validation
(`validateFileType`) are called directly, not through the injected interface, since both are pure
functions with no I/O — mocking them would only hide the real allowlist logic a test should actually
exercise.
**Reason:** Matches this codebase's standing pattern of injecting exactly the one dependency that
touches an external system (a repository, `BalanceEngine`, and now local disk) while calling pure
functions directly — the same reasoning that keeps `computeVatAmount`/`cycle-math.ts`'s `addCycle`
uninjected everywhere else they're used.
**Date:** 2026-08-10

### Backup Engine (Architecture §29): Prisma-native export, CLI-only restore, no dual-founder infrastructure

**Decision:** Founder locked the simplest of the options a 10-point research report presented
(2026-08-10): (1) **Mechanism** — Prisma-native logical export, not `pg_dump`. Reason given: the
system is already Node/Prisma, and this stays testable and restorable without a Docker/Postgres-
client-tools dependency this agent's own environment doesn't have. (2) **Restore confirmation** — no
dual-founder `Confirmation` model, approval API, or UI workflow. Restore stays CLI-only, requiring
direct server access; that access requirement, plus both founders agreeing out-of-band before running
it, satisfies BK-06/BR-07's spirit without inventing the first dual-confirmation infrastructure this
codebase has ever had for any of BR-07's six listed actions (period lock, restore, archiving-with-
history, Formal Equity Adjustment, Founder Loan, Reserve policy change — none of which has this
infrastructure today either). (3) **Encryption** — AES-256-GCM via a dedicated `BACKUP_ENCRYPTION_KEY`
(env-only, never reused from `MFA_ENCRYPTION_KEY`, never stored inside the backup itself; losing the
key makes the backup permanently unrestorable by design — no key-recovery mechanism). (4) **Storage**
— a configurable local directory (`BACKUP_STORAGE_DIR`, default `storage/backups`), separate from
`DOCUMENTS_STORAGE_DIR` and the Postgres Docker volume; no cloud/S3/automatic second-location sync —
the founder copies bundles to a separate drive manually. (5) **Frequency** — no application scheduler;
`npm run backup:create` run manually, ideally daily during active use; historical backups kept, no
automatic retention/deletion in V1.
**Reason:** Founder's explicit decisions, matching this round's own "Simple first" constraint and the
broader post-item-13 pivot to hardening work (Backup Engine → full-system audit → UI/UX cleanup)
rather than continuing to add business features.
**Date:** 2026-08-10

### Backup Engine: restore correctness — FK-ordered table list, explicit per-column type casts, and disabling only the three identity-generating triggers

**Decision:** `lib/backup.ts` restores all 33 application tables (`health_check` excluded —
operational, not application data) through a single hand-maintained `TABLE_RESTORE_ORDER` list,
ground-truthed against the live database's actual foreign-key constraints (queried directly via
`information_schema`, not inferred from reading `schema.prisma`) — the same "reviewable, hand-
maintained order" trade-off `verify-rollback.ts`'s own `MIGRATIONS_NEWEST_FIRST` list already makes.
Two tables with a nullable self-referencing foreign key (`journal_entries`:
`reversal_of_entry_id`/`source_entry_id`; `documents`: `version_of_document_id`) are exported and
restored ordered by their actual creation-timestamp column, so a row is always inserted after
whatever earlier row it points back to — discovered live that `journal_entries`'s own immutability
trigger (`trg_5`, unconditional, no exceptions) rules out the more obvious "insert NULL then UPDATE"
fix-up for a self-reference, since it blocks every UPDATE unconditionally.

Every column is cast to its own actual Postgres type on restore (`::"<udt_name>"`, read from
`information_schema.columns` per table), not just `uuid`/`jsonb` as first assumed — discovered live
that custom enum columns (`MoneyAccountType`, `JournalEntryType`, etc.) reject an untyped
text-bound parameter with the identical error class Postgres gives for an uncast `uuid` column
("column is of type X but expression is of type text"). Casting a built-in type to itself is a
harmless no-op, so one uniform rule covers both cases rather than hand-maintaining a list of "which
types need this."

Only the three BEFORE INSERT triggers that unconditionally overwrite a column with a server-generated
value and bump a sequence counter as a side effect — journal reference numbers (`trg_6`), invoice
numbers (`trg_8`), bill numbers (`trg_9`) — are disabled for the restore transaction and re-enabled
before commit. Every other trigger (balance, two-check, atomic reversal, immutability, audit
immutability) is a pure validator against already-valid historical data and is deliberately left
enabled during restore as a free extra integrity check. Re-enabling those three triggers requires
`SET CONSTRAINTS ALL IMMEDIATE` first — discovered live that Postgres refuses `ALTER TABLE ... ENABLE
TRIGGER` on `journal_entries` while its own deferred constraint triggers (balance, atomic reversal)
still have pending events queued from the just-completed inserts.
**Reason:** All three were discovered by actually running `backup:verify-drill` against the real
database's live data (1,580 rows across 33 tables) rather than synthetic test fixtures — real data
exercised enum columns, self-referencing rows, and the deferred-trigger interaction that synthetic
unit tests hadn't covered. Fixed immediately per this round's own instruction to report problems
rather than invent workarounds; none of the three fixes added new scope, only correctness to the
already-locked design.
**Date:** 2026-08-11

### Full-System Security & Integrity Audit: locked fix order, and the one item explicitly deferred

**Decision:** Founder reviewed the completed 11-area audit report (4 parallel research passes plus
direct review of Backup/Restore, Documents Vault, and Environment/Secrets) and locked: fix every 🔴
CRITICAL and 🟠 IMPORTANT finding, in the order the report recommended; change nothing else; add no
new feature, enterprise infrastructure, RBAC, SSO, WAF, SIEM, key-management service, notification
system, or unnecessary abstraction while doing so. The five fixes: (1) `docker-compose.yml`'s
committed default Postgres password + network-exposed port, (2) `ws.ts`'s missing MFA gate, (3)
`auth.login.failed` storing a raw, potentially-password-containing `attemptedName`, (4) the backup
manifest's unvalidated `storageKey`/`file` path-traversal gap, (5) Reconciliation's
`acceptCorrection`/`resolveDuplicate` not composing their journal write(s) and match update into one
transaction. `EquityEngine.allocateProfitOrLoss` (confirmed to have zero call sites anywhere in the
system) was explicitly **not** wired up this round — recorded as intentionally dormant, a decision to
make later, not a bug to silently fix by inventing a call site for it.
**Reason:** Founder's explicit instruction, matching this project's standing "Simple first" and
"fix only what's found, don't expand scope" discipline — the same restraint every other round this
session has applied to feature work now applied to hardening work.
**Date:** 2026-08-11

### Security audit finding: docker-compose.yml's committed default Postgres password was live in the actual local dev environment, not just a template risk

**Decision:** While implementing the docker-compose.yml fix, discovered that the root `.env`'s
`POSTGRES_PASSWORD` was still literally the placeholder text `change_me_in_local_env` from
`.env.example` — never actually changed since the project's initial setup. The earlier audit report
had incorrectly stated "your current dev setup is fine" based only on confirming a value existed,
not what it was. Rotated the live Postgres role password to a real random value (`ALTER ROLE`
against the running database, then updated both the root `.env` and `apps/api/.env` to match) so the
fix actually closes the real exposure, not just the template default.
**Reason:** A local-only, fully reversible correction made transparently as part of closing the
CRITICAL finding — leaving the actual password as a known, publicly-guessable placeholder while only
fixing the docker-compose.yml template would have left the real system exactly as exposed as before.
**Date:** 2026-08-11

### Security audit fix: `ReconciliationUnitOfWork` — a new, narrowly-scoped unit of work, `reverseWithinTransaction` exposed on JournalPostingService

**Decision:** `JournalPostingService`'s previously-private `reverseWithinTransaction` is now part of
its public interface (mirroring `postWithinTransaction`'s existing "for a caller that must combine a
reversal with another write in the same atomic transaction" contract exactly). A new
`ReconciliationUnitOfWork`/`ReconciliationWriteContext` (its own file, extending
`JournalWriteContext`, exposing `reconciliationMatchRepository` alongside the journal repositories)
composes `acceptCorrection`'s reverse+post+match-update and `resolveDuplicate`'s reverse+match-
update(+sibling-update) into one `runSerializable` call each. Deliberately its own dedicated
UnitOfWork, not folded into `JournalUnitOfWork` or `ReceiptUnitOfWork` — the same "new, narrowly
scoped unit of work per genuinely new atomic-write shape" precedent every other UnitOfWork in this
codebase already follows (`ReceiptUnitOfWork`, `PaymentUnitOfWork`, `OfficeExpenseUnitOfWork`,
`AssetUnitOfWork`, `SubscriptionUnitOfWork`). Event publishing for the composed reverse/post moved to
after the transaction commits, republishing `journal.reversed`/`journal.posted` (plus `equity.
changed` where applicable) exactly as `JournalPostingService`'s own `reverse()`/`post()` would have,
since `reverseWithinTransaction`/`postWithinTransaction` never publish anything themselves — same
"republish after this composed transaction commits" rule `ClientDueService`'s Receipt recording
already established.
**Reason:** Matches the codebase's own established, already-proven pattern exactly rather than
inventing a new composition technique — the same review that found the bug also found the fix
already had a template to follow.
**Date:** 2026-08-11

### UI/UX Cleanup Pass: 12-point founder checklist, cosmetic/structural only, no functionality change

**Decision:** Founder gave a concrete 12-point checklist for a system-wide UI/UX pass (third step of
the 2026-08-10 pivot: Backup Engine → security audit → **UI/UX cleanup**): white/cream primary theme;
consistent Nimikh branding; mobile responsive; simple navigation; remove unnecessary UI/fields/
buttons; plain-language labels; exactly one primary action per page/dialog; more whitespace/clean
typography; no unnecessary charts/animations/enterprise-style UI; an easy-to-follow Client → Deal →
Invoice → Payment workflow; the same visual language across Reports/Expenses/Budgets/Subscriptions;
consistent branding in invoice/print/export output — with the explicit, binding constraint "existing
functionality must not change, only make the UI/UX simple, clean, and user-friendly."
**Reason:** Founder's own instruction, framed as the last of the three post-item-13 hardening steps
before any further feature work is considered.
**Date:** 2026-08-11

### UI/UX Cleanup: light-mode surfaces warmed to cream; a 4-agent audit pass before touching ~40 page files

**Decision:** Ran a 4-way parallel read-only audit (ledger/accounting pages; Client→Deal→Invoice→
Payment workflow; Reports/Budgets/Subscriptions/Assets; shared components/app-shell/branding/mobile)
before making any change, each producing concrete file:line findings against the founder's 12-point
checklist — the same "research before touching many files" discipline this project uses for backend
rounds, applied here because the blast radius (~40 page files) was too large to safely improvise.
`index.css`'s light-mode tokens (`background`/`card`/`popover`/`secondary`/`muted`/`accent`/`border`/
`input`) moved from true-neutral white/gray (`hsl(0 0% ...)`) to a low-saturation warm hue (`hsl(30
...)`) at very high lightness — still reads as "white" at a glance, not a saturated beige. Dark mode,
text ink, and the brand accent are unchanged; card surfaces are kept slightly lighter than the page
background for gentle elevation, mirroring how they related to each other before.
**Reason:** The prior palette was explicitly documented as "fixed by the logo and should not drift
from it" — the founder's own new instruction is the authority that supersedes that prior lock; a
research pass first, given the scope, avoided the previously-documented rationale becoming a trap
where dozens of files got touched, missed, or double-touched without a clear before/after inventory.
**Date:** 2026-08-11

### UI/UX Cleanup: 16-link flat top nav replaced with a grouped left sidebar (desktop) / off-canvas drawer (mobile)

**Decision:** `app-shell.tsx`'s single-row, 16-link, `overflow-x-auto` horizontal nav (confirmed by
the audit to be a non-discoverable horizontal-scroll strip at 375px, with no scroll affordance) was
replaced with a left sidebar grouped into unlabeled root ("Dashboard"), "Ledger," "Business," and
"Insights" sections, each link carrying a small `lucide-react` icon. The exact same nav markup is
always mounted in the DOM (never conditionally rendered) — only its position is toggled via a CSS
transform — so mobile becomes an off-canvas drawer (hamburger toggle, backdrop, close button) sharing
the identical link set rather than a second copy to keep in sync. `Button`/`Input`/`Select` default
sizes were also bumped to the Design System's own already-documented-but-unmet 44×44px touch-target
minimum (`sm` stays a deliberately smaller compact variant for dense in-row table actions).
**Reason:** No amount of regrouping could make 16 text links "simple" in one horizontal row; a left
sidebar was the established reference (Stripe/Linear/Notion, already cited in this project's own
prior UI/UX guidance) and solves the mobile requirement structurally rather than as an afterthought.
**Date:** 2026-08-11

### UI/UX Cleanup: internal codes and IDs removed from founder-facing text; branding wired into print output

**Decision:** Removed every internal business-rule code (`(BR-10)`, `(BR-05)`, `(BR-15)`, `(BR-19)`,
`(DL-01 soft-delete)`), architecture citation (`Architecture §14.1 — Client Due.`,
`§14.2 — Vendor Due.`), and raw internal ID (a client's UUID shown on its own detail page and Edit
Profile dialog; truncated journal-line-ID fragments used as button labels in the Reconciliation
Workspace, replaced with plain ordinal "option 1/2" labels since no additional data-fetching was
in scope) found in founder-facing copy across ~20 files — all pure text edits, no logic touched. A
few multi-button header rows and one `Archive` button's color (`subscription-detail-page.tsx`, which
used `destructive` where the identical DL-01 action uses `outline` on Assets/Budgets) were brought in
line with their siblings. Separately, `BrandLogo` was found to only actually be used in the App Shell
and Login despite its own doc comment promising universal coverage — its own `useTheme()`-driven
light/dark selection also didn't actually force light-mode for print as claimed. Fixed `BrandLogo`
itself (a CSS `print:` pair, not JS, so it works even off-screen at print time) and wired it into
`invoice-print-view.tsx` (replacing a hand-duplicated `&lt;img&gt;`) and all 5 report pages' print
headers, which previously had no logo at all.
**Reason:** Directly answers checklist points 6 (plain language) and 12 (consistent branding in
print/export) with the lowest-risk class of change available — text and a missing wire-up, not new
behavior — while the Archive-button and multi-button-row fixes close concrete, agent-verified
inconsistencies against the majority pattern already established elsewhere in the app.
**Date:** 2026-08-11

---

### PWA over a separate native mobile app

**Decision:** The founder asked for a mobile app that stays in sync with the web app, same UI/UX,
also listed on the Google Play Store. Built this as a Progressive Web App (`vite-plugin-pwa`,
`apps/web/vite.config.ts`) rather than a separate native codebase, with Play Store presence to
follow later via a Trusted Web Activity (TWA) wrapper — the same PWA, listed as an installable app,
no second UI to build or maintain. The service worker precaches only the static app shell
(JS/CSS/HTML/icons/manifest, confirmed as exactly 7 entries in the build output) and registers no
runtime-caching rule for anything under `/api/` — API calls always go straight to the network,
untouched, with `navigateFallbackDenylist: [/^\/api\//]` as a second line of defense on SPA-routing
fallback. TWA/Play Store submission itself is blocked on the production domain
(`app.nimikh.com`) actually being live, since Android's Digital Asset Links verification needs to
fetch `/.well-known/assetlinks.json` from that real HTTPS origin — it is the next step once Oracle
Cloud deployment finishes, not before.
**Reason:** A hand-maintained separate native app (e.g. React Native) would need every future web
UI change ported and re-tested by hand in a second codebase — the opposite of the founder's
explicit "stays synced, same UI/UX" requirement, and a second UI to drift out of consistency with
[[UI/UX Cleanup Pass]]'s work. A PWA is definitionally the same app, so it cannot drift. Excluding
`/api/` from caching is non-negotiable for a financial system: a service worker that let a founder
view a stale cached balance while offline, believing it current, would be a correctness bug, not a
convenience — [[NFOS: correctness over speed]] applies here exactly as it does to the ledger itself.
**Date:** 2026-08-12

---

### Nimikh Business Management System Direction — IT-agency-specific philosophy, locked

**Decision:** The founder gave a detailed direction document reframing the product: Nimikh is an
IT agency (website/app/software/custom-system development), not a generic accounting tool, and the
system should be built around that specific business — Client → Deal → Services → Total Price →
Payments → Due → Documents → History as the core loop, in plain English throughout, with every
important money movement (Client Payment, Office Expense, Add Money to an account, Deal
agreements) having a clear record and, where it genuinely matters, supporting proof. The founder
explicitly does **not** want a new document system — the existing Documents Vault
([[nfos-client-management-business-ops-decisions]], [[NFOS post-v1 roadmap]] item 13) is reused
everywhere proof is needed, not rebuilt. Four areas were named high priority for a proof-attach
audit: Client Payment (Receipt), Office Expense, Add Money to a Money Account, and Deal.
**Audit findings (2026-08-12, before any implementation):**

- **Deal** — already close to the target shape: Total Contract Value, Payment Terms, Deliverables,
  Included Features, Notes, an Invoices table doubling as the payment plan (total/paid%/
  outstanding/status per invoice), and a `DocumentList` already wired in
  (`deal-detail-page.tsx`). No dedicated e-signature field exists — the founder's own "reuse
  Documents, don't build new systems" instruction implies a scanned/photographed signed
  agreement uploaded as a Document is the intended mechanism, not a digital-signature widget.
- **Client Payment (Receipt)** — `record-receipt-dialog.tsx` captures amount/money
  account/method/note, posts atomically to the ledger, but has **no inline proof field**. Proof
  can only be attached as a second, separate step via the parent Invoice's `DocumentList`
  after the receipt is recorded — real friction against "never confusion about where proof is."
- **Office Expense** — `create-office-expense-dialog.tsx` similarly has no inline proof field;
  proof is attached via a separate "Documents" button per row on `office-expenses-page.tsx`
  that opens a `DocumentList` dialog — works, but is also a two-step process.
- **Add Money to a Money Account** — the biggest gap: **no dedicated flow exists at all**.
  `money-account-detail-page.tsx` only offers Rename/Archive/a Journal link — today, recording
  money added to an account requires the raw double-entry Journal screen, the exact
  accounting-jargon experience this direction document asks to avoid for founder-facing actions.
  **Not yet decided:** which of these four gaps to close first, and in what order — deferred to the
  founder per their own "report ambiguity before a major decision, implement the smallest useful
  version" instruction in the same direction document, rather than building all four speculatively.
  **Reason:** [[NFOS: overall priority order]] (Accounting Correctness > Simplicity > User
  Friendliness) applies directly here — an inline proof field only helps if the founder never has to
  remember a separate step to use it, and a dedicated Add Money flow only helps if it's genuinely
  simpler than the Journal it replaces, not a second way to do the same accounting entry.
  **Date:** 2026-08-12

---

### Nimikh Business Management System Direction — Round 1 BUILT: inline proof (Receipt/Office Expense) + Add Money to Account

**Decision:** The founder chose "all three" from the four audited gaps in
[[nfos-it-agency-business-direction]] — inline proof on Client Payment, inline proof on Office
Expense, and a new "Add Money to Account" flow — built as one shared, reusable `ProofUpload`
component (a controlled file-picker only; it never uploads itself) wired into three places, plus
a new `MoneyDeposit` register mirroring `OfficeExpense`'s own architecture exactly: a simple table,
one atomic Journal/UnitOfWork write, no new document/storage system.

**Add Money's account mapping** (the one piece of real accounting design this round required):
Owner Money (Capital) credits the selected founder's own existing Capital account
(CAPITAL_CONTRIBUTION); Client Payment (no invoice) credits Project Revenue (REVENUE); Other
Income credits a new `7200 Other Income` account (REVENUE); Loan credits a new
`2500 Loans from Founders` liability account (FOUNDER_LOAN entry type, reused rather than adding a
new enum value — the account itself, not the entry type, is what disambiguates this from the
existing, opposite-direction `1250 Due from Founders` receivable). Both new accounts are additive
seed rows, not a schema/enum change beyond the one new `MoneyDeposit` table + its own
`MoneyDepositReason` enum.
**Reason:** Matches [[NFOS: correctness over speed]] and the founder's own "reuse what exists,
research first, report ambiguity before a major decision" instruction — the Loan-direction mixup
(crediting the wrong existing account) was caught during design, before any code was written, by
checking what `1250 Due from Founders` actually meant rather than assuming a name match was enough.
**Verified:** 10/10 new backend tests (service validation + real-database atomicity, covering all
four reason categories and specifically asserting the Loan credits the new liability account, not
the pre-existing opposite-direction one), 4/4 new frontend tests, 381/381 frontend suite,
`verify:rollback` full drill PASS (apply → rollback → reapply, schema and ledger behavior
identical), `audit:db`/`verify:audit-trail` both clean (1597-row hash chain unbroken). Live-verified
in a real authenticated browser session end-to-end: Owner Capital deposit with a proof file
attached, confirmed posted as Dr Bank/Cr Founder Capital and the document correctly linked, both
via direct database inspection and the register's own list view.

Also fixed two stale references to the founder's old name ("Mohiuddin R", corrected earlier this
session) that this round's testing surfaced: `test/helpers/db-test.ts`'s `getSeededFounders` helper
was still looking up the old name (breaking every atomicity test that used it) and
`verify-rollback.ts`'s hardcoded `MIGRATIONS_NEWEST_FIRST` list needed this round's new migration
added at the top, matching the same manual-update step every prior migration round required.
**Date:** 2026-08-12

---

**Last Updated:** 2026-08-12
