# N-FOS Financial Verification Framework

**Status:** Built and internally verified (typecheck + lint + full test run, all passing/skipping
as expected). **Not yet executed against a live PostgreSQL instance** — Docker Desktop has not
been confirmed running on this machine as of this writing. See [Execution status](#execution-status)
at the bottom for the honest, current breakdown of what has and has not actually run.

**Scope:** this is a permanent quality and verification layer around the existing Phase 1A schema
and triggers (`apps/api/prisma/schema.prisma`, `apps/api/prisma/triggers.sql`). It is not a
business feature, and it does not modify the locked Architecture in any way — it only re-verifies,
from the data itself, promises the Architecture already makes. Per the Development Specification,
**every future Phase must pass this framework before being considered complete.**

---

## Why this exists

The six database triggers are supposed to make several classes of ledger corruption impossible to
write in the first place. This framework does not trust that claim — it re-derives every invariant
independently from the raw data, so that a bug in a trigger, a manual database intervention, or a
future migration mistake would be caught here even if the write-time defense somehow failed. That
framing — "what if the trigger itself is wrong" — is the reason several of the harder pieces below
(the invariant test suite in particular) exist at all.

## The four layers

### 1. Ledger Verification Engine — `apps/api/src/verification/`

- `types.ts` — `CheckResult`, `CheckStatus` (`PASS` / `FAIL` / `WARNING`), `VerificationReport`,
  and `summarize()`, the pure function that rolls a list of checks up into one overall status
  (`FAIL` if anything failed, else `WARNING` if anything warned, else `PASS`).
- `balance-utils.ts` — every balance the engine reports is computed **two independent ways**
  (Prisma's aggregate API and a raw SQL `SUM`) and compared. There is no cached balance column
  anywhere in the schema (a deliberate Architecture decision — the journal is the only source of
  truth), so "is the balance right" can only ever mean "do two independent computations of it
  agree." `computeMoneyAccountBalance`, `computeAccountBalance`, `computeFounderEquity`, and
  `computeSystemWideTotals` all follow this pattern.
- `ledger-verification.ts` — the eight checks the user specified, run in parallel via
  `runLedgerVerification()`:

  | Check id                            | What it proves                                                                                                                                                                                                                                                              |
  | ----------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `journal-entries-balanced`          | Every entry's lines sum debits == credits (BR-01)                                                                                                                                                                                                                           |
  | `no-orphan-journal-lines`           | Every line resolves to a real journal entry                                                                                                                                                                                                                                 |
  | `no-orphan-references`              | **Combines the user's "no orphan records" and "valid UUID references" requirements** — they are the same underlying check (every FK across the schema resolves), so one function covers both rather than duplicating the same LEFT JOIN pattern seven times under two names |
  | `reference-numbers-valid`           | Every reference number matches `JE-YYYY-NNNNNN` and is unique                                                                                                                                                                                                               |
  | `money-account-balances-consistent` | Aggregate vs raw-SQL balance agree, per money account                                                                                                                                                                                                                       |
  | `founder-equity-consistent`         | Exactly 2 founders (Architecture SEC-01); both founders' Capital and Profit Share balances are internally consistent                                                                                                                                                        |
  | `no-negative-cash`                  | No money account balance is negative, unless an `overdraft_allowed` policy explicitly permits it (no such policy is seeded in Phase 1A, so today this has no exception case)                                                                                                |

  Every function is typed against `Prisma.TransactionClient` rather than the full `PrismaClient` —
  the real client structurally satisfies that narrower type, so production callers (the two CLI
  commands below) are unaffected, but it also lets the test suite run this exact engine inside a
  not-yet-committed test transaction against deliberately-corrupted data (see layer 2).

### 2. Financial Invariant Test Suite — `apps/api/test/`

Two kinds of DB-dependent test live here, both gated behind `isLiveDatabaseAvailable()` (an actual
`SELECT 1` probe — never assumed) and skipped cleanly, not hung or errored, when no live Postgres
is reachable:

- **`test/triggers/trigger-{1..6}-*.test.ts`** — one file per trigger (never two triggers verified
  in one file, per the Development Specification's Per-Trigger Test Suite Rule), each with
  Positive / Negative / Boundary / Concurrency groups where applicable. 47 tests total.
- **`test/verification/ledger-invariants.test.ts`** — proves the verification engine itself
  actually detects what it claims to, not just that it runs without throwing. This is the harder
  half: the triggers are specifically designed to make bad states unwritable through the normal
  insert path, so constructing a bad state to verify against requires deliberately working around
  that defense — see [Test harness design](#test-harness-design) below.
- **`test/verification/types.test.ts`** — DB-independent unit tests for `summarize()`'s aggregate
  rollup logic (PASS/WARNING/FAIL), since it's a pure function and doesn't need a database at all.

#### Test harness design

`apps/api/test/helpers/db-test.ts` is the shared harness every DB-dependent test file uses:

- **`isLiveDatabaseAvailable()`** — the only reliable way to know if Postgres is reachable is to
  ask it.
- **`withRollback(fn)`** — every test runs inside a `SERIALIZABLE` transaction that is _always_
  rolled back, win or lose. This is deliberate, not incidental: `journal_entries` and
  `journal_lines` are immutable (Trigger 5 blocks `UPDATE`/`DELETE` unconditionally), so a normal
  DELETE-based test-cleanup pattern would be blocked by the very trigger under test. A transaction
  that never commits never triggers immutability's protection in the first place, and it means
  running the test suite any number of times never leaves permanent noise in the real ledger.
- **`checkDeferredConstraintsNow(tx)`** — Triggers 1 (Journal Balance) and 4 (Atomic Reversal) are
  `DEFERRABLE INITIALLY DEFERRED`, meaning they only fire at `COMMIT`. Since `withRollback` never
  commits, tests that need to observe those two triggers' behavior must force early evaluation via
  `SET CONSTRAINTS ALL IMMEDIATE` — this helper does exactly that.
- **`bypassTriggersForTest(tx)`** — **test-only**, never used outside `test/`. Runs
  `SET LOCAL session_replication_role = replica`, a standard Postgres bulk-load technique that
  disables every trigger (including the internal ones that enforce foreign keys) for the rest of
  the transaction. This is how `ledger-invariants.test.ts` constructs the exact failure states —
  an unbalanced entry, a dangling foreign key, a malformed reference number — that the triggers
  exist to prevent, so the _verification engine_ can be proven to catch them independently. `LOCAL`
  scopes it to the current transaction only, so it can never leak into another test or a real
  connection.
- Seeded-data lookups (`getSeededFounders`, `getSeededAccount`, `getFounderEquityAccounts`) —
  Phase 1A's two founders and Chart of Accounts are fixture data from `prisma/seed.ts`, not
  per-test fixtures; these helpers look them up rather than creating duplicates. Money Accounts are
  never seeded (real bank names are founder-provided), so `createTestMoneyAccount` makes one per
  test, inside the rollback.

### 3. Scenario Test Library — `apps/api/test/scenarios/`

- **`scenario-helpers.ts`** — **verification-only** journal-posting helpers (`founderInvests`,
  `payExpense`, `receiveClientAdvance`, `receiveClientFinalPayment`, `allocateProfit`,
  `withdrawProfit`, `returnCapital`, `reverseEntry`). These are explicitly **not** the production
  Service Layer (Step 4 of the 11-step Implementation Methodology, not yet built as of Phase 1A) —
  they exist only so this test file can construct realistic, correctly-shaped entries. This file
  must never be imported from `src/`; when the real Service Layer is built in a later phase, it
  supersedes this file for anything business-facing.
- **`nimikh-scenarios.test.ts`** — ten scenarios posted as one continuous narrative (later
  scenarios build on earlier ones' state, the way the real ledger would), each asserted against its
  expected resulting balance immediately: two founders each investing ৳100,000 capital, a domain
  purchase, a hosting renewal, a client advance, a client final payment, a 50/50 profit allocation,
  a profit withdrawal, a capital return, and a reversal of the (deliberately mistaken) domain
  purchase. Ends with a full `runLedgerVerification()` pass across the whole accumulated state.

### 4. Stress Test — `apps/api/test/stress/stress-test.test.ts`

Posts 100, 1,000, and 10,000 journal entries via `createMany` (not the one-row-at-a-time helpers
used everywhere else — this measures something closer to real bulk-posting throughput, and
Postgres still fires every row-level trigger once per row within a multi-row `INSERT`, so trigger
correctness under `createMany` is exactly as real as under individual inserts). At each volume it
asserts:

1. the correct number of entries were posted,
2. `runLedgerVerification()` still reports a clean `PASS` at that scale, and
3. the resulting money balance exactly matches the analytically-expected total — **no balance
   drift**.

**Skipped by default.** Set `RUN_STRESS_TESTS=1` to include it in a run; it is deliberately excluded
from routine `npm test` because posting and verifying 10,000+ entries is slow by design, and every
routine run shouldn't pay that cost.

---

## How to run it

All commands run from `apps/api/` unless noted.

```bash
# Everything except the stress test (fast, safe to run constantly):
npm test

# Include the stress test:
RUN_STRESS_TESTS=1 npm test

# Database Integrity Audit — raw PASS/FAIL/WARNING check list against the live database:
npm run audit:db

# Financial Health Report — the same engine, presented as a business-facing report
# (Journal Entries, Journal Lines, Accounts, Money Accounts, Founder Equity, Balance
# Status, Integrity Status):
npm run verify:ledger
```

Both CLI commands load `apps/api/.env` (via `tsx --env-file=.env`) and connect to whatever
`DATABASE_URL` is configured there. `audit:db` and the underlying test suite exit non-zero **only**
on an overall `FAIL` — a `WARNING` (e.g. "no money accounts configured yet") is informational and
never blocks.

### Interpreting a check result

| Status    | Meaning                                                                                                                                                                                                            | Action                                                                                                                                                                                                                    |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PASS`    | The invariant holds.                                                                                                                                                                                               | None.                                                                                                                                                                                                                     |
| `WARNING` | Nothing is wrong, but there's nothing to verify yet (e.g. zero money accounts configured), or a documented exception is in effect (e.g. a negative balance that an `overdraft_allowed` policy explicitly permits). | Review if unexpected; otherwise informational.                                                                                                                                                                            |
| `FAIL`    | An invariant the triggers are supposed to guarantee does not hold.                                                                                                                                                 | Treat as a serious finding — per each check's own message, this means either a trigger has a bug, a manual intervention bypassed one, or a migration broke one. Do not proceed with the Phase in progress until resolved. |

## What this framework does **not** verify

Being explicit about scope, matching this project's standing practice of never overclaiming:

- **Business correctness of amounts** — the engine proves the ledger is internally consistent (it
  balances, references resolve, balances agree across computation methods), not that a given
  invoice or expense was the _right_ amount to post. That's a Service Layer / UI concern, not a
  ledger-integrity concern.
- **Authorization / access control** — out of scope; Founder Login hasn't been built yet (Phase 1A
  intentionally builds the ledger before authentication).
- **Money Account balance vs a bank statement** — that's the future Bank Reconciliation Engine
  (Architecture, Future Version), a distinct feature from ledger self-consistency.
- **Duplicate reference numbers** are additionally guarded by a real unique database constraint
  (not just the check) — meaning that specific failure mode is close to unconstructable even for
  the invariant test suite, which is a good thing, not a gap: see the check's own code comment.

---

## Execution status

Everything above has been **built and internally verified**: `npm run typecheck`, `npm run lint`,
and `npm test` (via `vitest run`) all succeed — 11 DB-independent tests pass, and 67 DB-dependent
tests across the trigger suites, the invariant suite, the scenario library, and the stress test all
skip cleanly (not error, not hang) because `isLiveDatabaseAvailable()` correctly detects that no
live PostgreSQL instance is reachable on this machine (`docker --version` still returns
"command not found" as of this writing — see the project's Docker resolution notes).

**Not yet run:** any of the 67 skipped DB-dependent tests, `npm run audit:db`, or
`npm run verify:ledger` against real data — all three require a live database that is not currently
available in this environment. Both CLI commands were confirmed to load their real configuration
and fail with an honest, correctly-attributed connection error (not a crash, not a silent success)
when run against the unreachable database, which is the correct behavior for this state.

Once Docker Desktop is installed and PostgreSQL is running (per the project's established 7-step
post-install sequence), the outstanding step is: run `npm test`, `RUN_STRESS_TESTS=1 npm test`,
`npm run audit:db`, and `npm run verify:ledger`, then update this section with the real results.
