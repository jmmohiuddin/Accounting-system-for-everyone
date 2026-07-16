# NIMIKH FOS — KNOWN ISSUES

Every known bug, blocker, or accepted tradeoff. An item here is either **Open** (needs action) or
**Resolved** (kept for history, never deleted). "Accepted tradeoff" items are deliberately not
bugs — they're documented so a future developer doesn't rediscover them and "fix" them into
unnecessary complexity.

---

## Open

### Docker Desktop not installed

- **Status:** Open
- **Priority:** High (blocking)
- **First identified:** 2026-07-15
- **Last confirmed still blocking:** 2026-07-16 (`docker --version`, `docker ps` both fail:
  command not found; no local Postgres service found either)
- **Impact:** Blocks Phase 1A Steps 2-3 (migration, live trigger tests), and by pipeline-order
  extension, every step after that (Service Layer, API, UI). Nothing DB-dependent can move
  forward.
- **Owner:** Founder (chose to install Docker Desktop themselves — "the standard local dev
  environment for this project, do not replace it," see DECISIONS.md)
- **Workaround:** None adopted — deliberately. See DECISIONS.md "Docker Desktop as standard local
  dev environment" for why a workaround (e.g. a cloud Postgres instance) was not substituted.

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

**Last Updated:** 2026-07-16
