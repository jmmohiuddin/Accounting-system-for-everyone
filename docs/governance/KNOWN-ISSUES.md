# NIMIKH FOS — KNOWN ISSUES

Every known bug, blocker, or accepted tradeoff. An item here is either **Open** (needs action) or
**Resolved** (kept for history, never deleted). "Accepted tradeoff" items are deliberately not
bugs — they're documented so a future developer doesn't rediscover them and "fix" them into
unnecessary complexity.

---

## Open

None currently.

---

## Accepted Tradeoffs (not bugs — do not "fix" without re-reading the reasoning)

### `npm audit` reports Vite/Vitest dev-tooling vulnerabilities

- **Status:** Open, deliberately deferred
- **Priority:** Low
- **First identified:** 2026-07-15 (infrastructure phase)
- **Detail:** Vulnerabilities are in the dev server / test runner chain only, not shipped to
  production. Fixing requires an unverified major Vite version jump.
- **Target:** Revisit before Phase 6 hardening.

### No SVG rasterization tool available in this environment

- **Status:** Open, deliberately deferred
- **Priority:** Low
- **First identified:** 2026-07-16 (branding phase)
- **Detail:** ImageMagick, Inkscape, `rsvg-convert`, `sharp`, `cairosvg` — none present. Only
  matters when a precise multi-resolution export (Android adaptive icon layers, a `.ico`, a
  desktop icon bundle) is actually needed — not before.
- **Target:** Install one of the above as a dev dependency when Android/Desktop client work
  actually begins (Future Version, well past Phase 6).

### `entity_tags` polymorphic join table has no DB-level foreign key

- **Status:** Acknowledged, permanent — not scheduled for change
- **Priority:** N/A
- **Detail:** A generic `entity_type` + `entity_id` pair can't carry a real FK constraint. This is
  an accepted, common tradeoff at 2-user scale (Architecture Audit finding F28), documented so it
  reads as a conscious decision, not a defect a future developer "fixes" into unnecessary
  complexity.

---

## Resolved

### Rollback Verification technical debt (Phase 1A) — apply → rollback → reapply never proven

- **Status:** Resolved (2026-07-19)
- **Priority (when open):** Medium — not blocking (no destructive migration was planned or applied
  while open), but a financial system's migration history should not carry an unproven assumption
  indefinitely.
- **First identified:** 2026-07-17, at the Phase 1A freeze (`PHASE-1A-RELEASE.md`'s "Technical
  Debt" section — that document is a frozen point-in-time snapshot and is intentionally not edited
  to reflect this resolution; this entry is the durable record instead). The Development
  Specification's own Rollback Test Requirement calls for "Apply → Rollback → Apply Again" as a
  distinct, mandatory step; neither of the two applied migrations had a hand-written rollback
  script, and the drill itself had never been run.
- **Fix:** Added `rollback.sql` alongside each migration
  (`apps/api/prisma/migrations/20260717200419_phase_1a_core_ledger/rollback.sql`,
  `.../20260717234517_phase_1c_founder_auth/rollback.sql`) and a new CLI drill,
  `npm run verify:rollback` (`apps/api/src/cli/verify-rollback.ts`). The drill creates a disposable
  scratch database (never the real one), applies both migrations, snapshots the schema/triggers/
  functions and runs a functional smoke check (balanced entry posts, unbalanced entry rejected,
  immutability enforced, reference numbers assigned), rolls both migrations back in reverse order,
  confirms via `prisma migrate diff --to-empty` that only Prisma's own bookkeeping table remains,
  re-applies both migrations, and asserts the post-reapply schema and trigger behavior are
  byte-for-byte identical to the first apply. Run twice for repeatability; passed both times. The
  real database (`nfos`) was never connected to at any point — confirmed via `npm run audit:db`
  before and after, both times identical (0 journal entries, 33 accounts, 2 founders, same
  benign "no Money Accounts configured" warning).
- **Related finding, not a bug:** `prisma migrate resolve --rolled-back` only works on a migration
  that failed mid-apply (error `P3012` otherwise) — it has no mode for recording an intentional
  rollback of a successfully-applied migration. See DECISIONS.md for the workaround used.

### Docker Desktop crashed on startup ("Inference manager" socket error)

- **Status:** Resolved (2026-07-19)
- **Priority (when open):** Medium (blocking local dev DB access, not a code defect)
- **First identified:** 2026-07-19, mid-session during Chart of Accounts live browser
  verification — Docker Desktop had stopped running (cause unrelated to this project) and
  relaunching it hit `starting services: initializing Inference manager: listening on
unix://C:/Users/.../Docker/run/dockerInference: remove ...: The file cannot be accessed by the
system`, throwing a blocking error dialog offering only "Quit" or "Reset to factory defaults."
- **Root cause:** A stale/locked runtime socket file left over from Docker Desktop's previous
  shutdown; unrelated to this project's code, containers, or `docker-compose.yml`.
- **Fix:** Founder relaunched Docker Desktop; the underlying container (`nfos-postgres`) came back
  healthy with all data intact once the engine recovered — no volume reset, no data loss.
  Explicitly did **not** use "Reset to factory defaults" (would have wiped local containers/
  volumes) — this agent flagged the error and waited rather than taking a destructive recovery
  action unilaterally.

### Docker Desktop not installed

- **Status:** Resolved (2026-07-17)
- **Priority (when open):** High (blocking)
- **First identified:** 2026-07-15
- **Root cause:** Docker Desktop was never installed; once installed, required WSL2 (also not
  installed); once WSL2 was installed, a corrupted Unix-socket reparse point in
  `%LOCALAPPDATA%\Docker\run\` required a full Windows restart to clear (not removable via
  `rm`/`Remove-Item`/`wsl --shutdown`).
- **Fix:** Founder installed WSL2 and Docker Desktop, then restarted the machine. Confirmed
  reachable via `docker compose up -d postgres` + healthcheck.

### `getAccountBalance()` hard-coded the credit-normal sign convention for every account type

- **Status:** Resolved
- **Priority (when open):** High — a real financial-reporting correctness bug, not just a test
  artifact. Affected both the production Balance Engine (`BalanceEngineImpl.getAccountBalance()`)
  and the independent verification layer (`computeAccountBalance()` in `balance-utils.ts`).
- **First identified:** 2026-07-17, during the first live-database run of the Scenario and
  Transaction Engine integration test suites (an EXPENSE account balance and a Fixed Assets
  balance both reported with the wrong sign).
- **Root cause:** Both functions unconditionally computed `credit - debit` (correct only for
  LIABILITY/EQUITY/REVENUE/OTHER accounts). ASSET and EXPENSE accounts are debit-normal
  (`debit - credit`), so their balances came back negated. `financial-calculation.service.ts` had
  already worked around this in one call site with a manual `.negated()` call — itself a sign that
  the underlying function's contract was wrong, not a legitimate fix.
- **Fix:** Both functions now look up the account's `type` and apply the correct normal-balance
  formula. Removed the `.negated()` workaround. Updated `ReportService.getTrialBalance()`'s
  column-classification logic to use account type instead of the old raw-sign trick it had
  previously (and correctly, by lucky mathematical equivalence) relied on — verified the new logic
  produces identical output for every well-behaved account.

### `JournalPostingService.reverse()`/`post()` re-mapped already-typed AppErrors

- **Status:** Resolved
- **Priority (when open):** Medium — didn't corrupt any data, but silently discarded a correctly-
  thrown domain error's type and message (a BR-02 "reversal of a reversal" `ValidationError`
  became a generic 500 `UnrecognizedLedgerDatabaseError`), which would have broken API error
  handling for this case once wired up in Phase 1C.
- **First identified:** 2026-07-17, during the first live-database run of the Journal Posting
  Service integration test suite.
- **Root cause:** Both methods' `catch` blocks called `mapDatabaseError(error)` unconditionally —
  correct for raw Postgres/Prisma errors, but wrong for the pre-emptive `ValidationError`s
  `reverseWithinTransaction()` already throws before touching the database (BR-02 self-reversal
  check, source-entry-of-an-allocation check).
- **Fix:** Added `rethrowKnownOrMapDatabaseError()` — re-throws an already-typed `AppError`
  unchanged, only calls `mapDatabaseError()` for genuinely unrecognized errors.

### 4 more caller-supplied lookups leaked raw Prisma errors instead of NotFoundError

- **Status:** Resolved
- **Priority (when open):** Medium — same class as the `resolveMoneyLocation` bug below, found
  via a systematic follow-up grep across the whole Service Layer rather than by accident.
- **First identified:** 2026-07-16, during a second, explicitly-requested hardening pass
- **Root cause:** `Transaction Engine`'s `recordExpense`/`recordIncome` (`categoryAccountCode`/
  `revenueAccountCode`), `Equity Engine`'s `resolveMoneyAndEquity` (`founderId`, for the three
  founder-equity actions), and `Report Service`'s `getFounderEquityStatement` (`founderId`) all
  used `findUniqueOrThrow`/`findFirstOrThrow` on a value the caller supplies, not a fixed/seeded
  one.
- **Fix:** `resolveAccountByCode()` (new shared helper, also removes duplicated "look up +
  verify type" logic) for the account-code cases; explicit `findFirst` + `NotFoundError` for the
  two `founderId` cases. Verified exhaustively (grepped every remaining lookup in
  `apps/api/src/services/`) that no further instances of this bug class exist.

### `recordExpense`/`recordIncome` silently discarded the `description` field

- **Status:** Resolved
- **Priority (when open):** Medium — not a financial-correctness bug (amounts/accounts were
  always correct), but a real data-loss gap: a founder-supplied description never reached the
  posted entry.
- **First identified:** 2026-07-16, during the Service Layer hardening self-review
- **Root cause:** Both methods validated `description` via their zod schema but never passed it
  as `reason` in the `journalPosting.post()` call — `recordAssetConversion` did this correctly,
  the other two didn't.
- **Fix:** Both now pass `reason: parsed.description` through, matching `recordAssetConversion`.

### Unknown `moneyAccountId` surfaced a raw Prisma error instead of `NotFoundError`

- **Status:** Resolved
- **Priority (when open):** Medium — not silently wrong data, but an unfriendly, unmapped
  failure mode inconsistent with how the rest of the codebase (e.g. Money Account Service's own
  `getById`) already handles a missing record.
- **First identified:** 2026-07-16, during the Service Layer hardening self-review
- **Root cause:** `resolveMoneyLocation` (and the duplicated code it replaced) used
  `findUniqueOrThrow` for the founder-supplied `moneyAccountId`.
- **Fix:** Changed to `findUnique` + explicit `NotFoundError` for the founder-supplied id;
  `findUniqueOrThrow` correctly remains for the GL-account lookup right after, since that code
  always comes from a fixed, seed-guaranteed 3-value set, never founder input — a miss there
  should fail loudly (broken seed), not be swallowed as a graceful 404.

### Test harness silently ran outside Serializable isolation (`isolation` vs `isolationLevel`)

- **Status:** Resolved
- **Priority (when open):** High — undermined the Two-Check Rule concurrency tests' own claim
  ("Runs `fn` inside a SERIALIZABLE transaction... matching the production concurrency
  requirement") without any error, since Prisma silently ignores an unrecognized `$transaction`
  option instead of rejecting it.
- **First identified:** 2026-07-16, while typechecking the new Core Financial Engine
- **Root cause:** `apps/api/test/helpers/db-test.ts`'s `withRollback` passed
  `{ isolation: Prisma.TransactionIsolationLevel.Serializable }` — the real Prisma option is
  `isolationLevel`, confirmed against the generated client's own type definitions
  (`node_modules/.prisma/client/index.d.ts`). This was never caught because
  `apps/api/tsconfig.json` excludes `test/` from `npm run typecheck` entirely, and Vitest's
  transform layer doesn't do full type checking.
- **Fix:** Corrected to `isolationLevel` in `db-test.ts`. Added `apps/api/tsconfig.test.json`
  (includes `test/**/*.ts`) and wired it into the `typecheck` script so this class of bug can't
  recur silently. No live test had actually run against this bug yet (Docker still blocked when
  it was found), so no verification result needs to be distrusted retroactively — this was caught
  before it could matter, which is the point of catching it now.

### Uncommitted Financial Verification Framework

- **Status:** Resolved
- **Priority (when open):** Medium
- **Resolved:** 2026-07-16
- **Fix:** Committed as `3775a2e` (`feat(api): add financial verification framework`); the
  governance folder itself followed as `7381003`.

### `@fastify/jwt` v9 transitive CVE (`fast-jwt` JWT-auth-bypass)

- **Status:** Resolved
- **Priority (when open):** High
- **Resolved:** 2026-07-15, during infrastructure setup
- **Fix:** Upgraded to `@fastify/jwt@^10.2.0` before proceeding with any auth scaffolding.

### Prisma camelCase-quoted column default (would have broken every trigger)

- **Status:** Resolved
- **Priority (when open):** Critical (would have silently broken every hand-written trigger on
  first migration)
- **Resolved:** 2026-07-16, caught via `prisma migrate diff --from-empty --to-schema-datamodel
--script` before any migration ever ran
- **Fix:** Added explicit `@map()` to every field in `schema.prisma`; re-verified the diff output
  matches `triggers.sql`'s column references exactly.

### Prisma's `@default(uuid(7))` syntax accepted but unverifiable at runtime

- **Status:** Resolved
- **Priority (when open):** High (would have meant trusting an unverified ID-generation code
  path in a financial system)
- **Resolved:** 2026-07-16
- **Fix:** Moved UUIDv7 generation to application code (`apps/api/src/lib/id.ts`), empirically
  verified via `apps/api/test/id.test.ts` (version-nibble check + monotonic sort test).

### Three Policy values stored as native JSON numbers (float risk)

- **Status:** Resolved
- **Priority (when open):** High (financial amounts as IEEE754 doubles)
- **Resolved:** 2026-07-16
- **Fix:** `expense_receipt_threshold`, `asset_capitalization_threshold`, `reserve_floor_amount`
  now stored as decimal-string literals (`"5000.00"`) inside the Policy JSONB value.

---

**Last Updated:** 2026-07-19
