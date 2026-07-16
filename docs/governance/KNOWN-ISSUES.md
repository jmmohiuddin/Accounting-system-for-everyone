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

### Uncommitted Financial Verification Framework

- **Status:** Open
- **Priority:** Medium
- **First identified:** 2026-07-16
- **Impact:** Real, finished, internally-verified work (`src/verification/`, `src/cli/`, 6
  trigger test suites, scenario library, stress test, `docs/FINANCIAL-VERIFICATION.md`) sits only
  in the working tree. Low risk of loss (local filesystem), but should be committed so project
  history reflects what actually exists.
- **Owner:** Whoever resumes development next.
- **Workaround:** None needed — just commit it.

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
