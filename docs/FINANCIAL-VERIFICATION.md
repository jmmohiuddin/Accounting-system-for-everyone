# N-FOS Financial Verification Framework

**Status (2026-08-17):** Built and **executed live against PostgreSQL**. `npm run audit:db` was run
against the live database on 2026-08-17 at 05:52 UTC and returned **11 passed, 1 warning, 0
failed** — 9 ledger checks and 3 audit-chain checks; the single warning is the documented "no Money
Accounts configured yet" informational case. See [Execution status](#execution-status) at the
bottom for the current breakdown, and the superseded 2026-07-16 status it replaces.

> **Correction note — 2026-08-17 (roadmap item 0.10, audit finding AUD-72).** Until this date the
> header above still read _"Not yet executed against a live PostgreSQL instance — Docker Desktop
> has not been confirmed running on this machine."_ That has been false since 2026-07-17, when the
> first live migration was applied (`b462d5a`) and Phase 1A was verified live (`699f962`) — a
> thirteen-month-in-project-time claim that survived only because nothing forced this file to be
> touched when the fact changed. Corrected here alongside four other drifted claims: the trigger
> count (6 → 10 numbered triggers / 11 `pg_trigger` objects), the check count (7 → 9; INV-03 and
> INV-14 added), the trigger test-file count (6 → 9), and the two "not built yet" notes under
> [What this framework does not verify](#what-this-framework-does-not-verify) that have since been
> built. Per R-12 this file is updated in the same commit as the change it describes; that this
> correction was needed at all is the process failure being recorded.

**Scope:** this is a permanent quality and verification layer around the schema and triggers
(`apps/api/prisma/schema.prisma`; the trigger bodies live in the applied migrations under
`apps/api/prisma/migrations/`, **not** in `apps/api/prisma/triggers.sql`, which is retained as the
original staged source and is no longer the deployed artifact). It is not a business feature, and
it does not modify the locked Architecture in any way — it only re-verifies, from the data itself,
promises the Architecture already makes. Per the Development Specification, **every future Phase
must pass this framework before being considered complete.**

---

## Why this exists

The database triggers (six at Phase 1A; **ten numbered triggers occupying eleven `pg_trigger` objects**
as of 2026-08-17 — Trigger 5 is two objects, one per immutable table) are supposed to make several
classes of ledger corruption impossible to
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
- `ledger-verification.ts` — **nine** checks, run in parallel via `runLedgerVerification()`.

  **Corrected 2026-08-17.** This line said "the eight checks the user specified" from the
  beginning, but the table below only ever listed **seven** — `computeSystemWideTotals` existed in
  `balance-utils.ts` and was never called by any check, so the headline double-entry invariant was
  the one thing this engine did not actually verify. INV-03 is now implemented and asserted, and
  `no-postings-into-locked-periods` (INV-14) was added in the same pass, bringing the real total to
  nine. That file's own header comment now carries the numbered list and says explicitly that the
  count is load-bearing: anyone adding or removing a check edits the comment and
  `runLedgerVerification`'s array together, or the comment starts lying again. Keep this table in
  step with it for the same reason.

  | Check id                            | What it proves                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
  | ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | `journal-entries-balanced`          | Every entry's lines sum debits == credits (BR-01)                                                                                                                                                                                                                                                                                                                                                                                                                                   |
  | `no-orphan-journal-lines`           | Every line resolves to a real journal entry                                                                                                                                                                                                                                                                                                                                                                                                                                         |
  | `no-orphan-references`              | **Combines the user's "no orphan records" and "valid UUID references" requirements** — they are the same underlying check (every FK across the schema resolves), so one function covers both rather than duplicating the same LEFT JOIN pattern seven times under two names                                                                                                                                                                                                         |
  | `reference-numbers-valid`           | Every reference number matches `JE-YYYY-NNNNNN` and is unique                                                                                                                                                                                                                                                                                                                                                                                                                       |
  | `money-account-balances-consistent` | Aggregate vs raw-SQL balance agree, per money account                                                                                                                                                                                                                                                                                                                                                                                                                               |
  | `founder-equity-consistent`         | Exactly 2 founders (Architecture SEC-01); both founders' Capital and Profit Share balances are internally consistent                                                                                                                                                                                                                                                                                                                                                                |
  | `no-negative-cash`                  | No money account balance is negative, unless an `overdraft_allowed` policy explicitly permits it (no such policy is seeded in Phase 1A, so today this has no exception case)                                                                                                                                                                                                                                                                                                        |
  | `system-wide-debits-equal-credits`  | **Added 2026-08-17.** Across the entire ledger, `SUM(debit) == SUM(credit)` — INV-03, the headline double-entry invariant (Domain Map §4, AC-076). Distinct from `journal-entries-balanced`, which proves each entry balances individually: this proves the ledger balances as a whole, which is what a corrupted or partially-restored table would break                                                                                                                           |
  | `no-postings-into-locked-periods`   | **Added 2026-08-17.** No journal entry has a `server_created_at` later than the `locked_at` of a `CLOSED`/`LOCKED` fiscal period covering its `entry_date` — INV-14. Backed by **Trigger 10** (P0009), added the same day, which _prevents_ the write; this check is the independent detection half, and would surface a violation that arrived before the trigger existed or around it. Treat a FAIL here as "the statements published for that period are no longer reproducible" |

  Every function is typed against `Prisma.TransactionClient` rather than the full `PrismaClient` —
  the real client structurally satisfies that narrower type, so production callers (the two CLI
  commands below) are unaffected, but it also lets the test suite run this exact engine inside a
  not-yet-committed test transaction against deliberately-corrupted data (see layer 2).

### 2. Financial Invariant Test Suite — `apps/api/test/`

Two kinds of DB-dependent test live here, both gated behind `isLiveDatabaseAvailable()` (an actual
`SELECT 1` probe — never assumed) and skipped cleanly, not hung or errored, when no live Postgres
is reachable:

- **`test/triggers/trigger-{1..9}-*.test.ts`** — one file per trigger (never two triggers verified
  in one file, per the Development Specification's Per-Trigger Test Suite Rule), each with
  Positive / Negative / Boundary / Concurrency groups where applicable. 47 tests across Triggers
  1-6 at Phase 1A; **updated 2026-08-17** — Triggers 7 (audit-event immutability), 8 (invoice
  number) and 9 (bill number) arrived with the audit-trail, client-due and vendor-due migrations
  and each brought its own file, so the directory is now nine files, not six.
- **`test/errors/LedgerErrors.test.ts`** — **added 2026-08-17 (TR-DB-01).** Proves the trigger
  error mapping maps by PostgreSQL **ERRCODE**, not by message substring, on both the raw and ORM
  Prisma error paths — and, in a `describe.runIf(dbAvailable)` block, provokes each of P0001-P0009
  against the real database and asserts the specific typed error and HTTP status that comes back.
  The mapping is in `apps/api/src/errors/LedgerErrors.ts`, whose header carries the authoritative
  trigger → ERRCODE table.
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
  `SET CONSTRAINTS ALL IMMEDIATE` — this helper does exactly that. (Live-confirmed 2026-08-17 by
  direct `pg_trigger` query: `tgdeferrable`/`tginitdeferred` are true on `trg_1_journal_balance`
  and `trg_4_atomic_reversal` and on no other trigger, exactly as this paragraph claims.)

  **This test-only workaround turned out to be describing a production defect.** Investigating why
  the harness needed it (roadmap item 0.2, 2026-08-17) established that when a DEFERRED constraint
  trigger rejects at `COMMIT`, **Prisma does not throw** — it logs `transaction failed to commit`
  at error level and `$transaction` resolves normally with the callback's return value. Production
  callers were therefore being told a write had succeeded while nothing was written: not a
  rejection, not a crash, a false confirmation. All nine Units of Work now force the same check
  inside the transaction via `apps/api/src/repositories/shared/serializable-write.ts`, whose header
  comment is the authoritative explanation (including why the DEFERRED mode is restored afterwards
  — `SET CONSTRAINTS` is transaction-scoped, and leaving it IMMEDIATE would break `reverse()`,
  which legitimately passes through an invalid intermediate state). This is the clearest
  vindication so far of this framework's founding premise: the framework was built on "what if the
  trigger itself is wrong," and what it actually caught was the driver silently swallowing a
  trigger that was right.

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
  supersedes this file for anything business-facing. **Status update 2026-08-17:** the real Service
  Layer now exists (`apps/api/src/services/`, 28 service directories), so that supersession has
  happened — these helpers survive only as test scaffolding and must not be read as a second
  implementation of posting logic.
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

### 5. Audit Trail Verification — `apps/api/src/verification/audit-trail-verification.ts`

**Documented 2026-08-17 — this layer was built with the Audit Trail hash-chain module (`0902274`,
2026-07-20) and this file was never updated to mention it.** Same shape as layer 1, applied to
the tamper-evident audit chain (Architecture §22, AT-02) rather than the ledger: three checks —
sequence has no gaps or duplicates, every row's `prevHash` matches its predecessor's `hash`, and
every row's stored hash matches a fresh recomputation. Its own test file is
`test/verification/audit-trail-verification.test.ts`; its CLI is `npm run verify:audit-trail`.
`npm run audit:db` runs it alongside the ledger checks, which is why that command reports twelve
checks, not nine.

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

# Added since Phase 1A; documented here 2026-08-17:
npm run verify:audit-trail   # audit hash-chain only (layer 5 above)
npm run verify:rollback      # apply -> rollback -> reapply drill on a scratch database
npm run backup:verify-drill  # backup -> restore -> verify drill (Architecture §29)
```

The last three, plus `audit:db`, are what the **nightly integrity workflow**
(`.github/workflows/nightly-integrity.yml`) runs on a schedule, so a regression in any of them
surfaces without waiting for someone to run it by hand.

**Run the test suite single-threaded.** `npm test -- --no-file-parallelism` passes in full; a
default parallel run fails 8-13 tests at random. This is a known, **diagnosed but not yet fixed**
issue (roadmap item 0.7) — the cause is every test file sharing one development database, not any
defect in the checks themselves. See `KNOWN-ISSUES.md`.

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
- **Authorization / access control** — out of scope for this framework. (Corrected 2026-08-17: this
  line used to add "Founder Login hasn't been built yet." It has been built since Phase 1C,
  2026-07-17 — Argon2id, JWT with refresh-token rotation, `requireFounder`, and MFA/TOTP. Auth is
  still outside this framework's scope; it is no longer unbuilt.)
- **Money Account balance vs a bank statement** — that's the Bank Reconciliation Engine, a distinct
  feature from ledger self-consistency. (Corrected 2026-08-17: this line called it "the future Bank
  Reconciliation Engine (Architecture, Future Version)" on both counts wrongly — it was V1 scope,
  not Future Version, and it shipped and was live-verified 2026-07-23, `5178ef5`. The scope
  boundary this bullet draws is unchanged: reconciliation against an external statement is that
  engine's job, not this framework's.)
- **Duplicate reference numbers** are additionally guarded by a real unique database constraint
  (not just the check) — meaning that specific failure mode is close to unconstructable even for
  the invariant test suite, which is a good thing, not a gap: see the check's own code comment.

---

## Execution status

**Current — 2026-08-17.** This framework runs live. Evidence, first-hand, on this date:

- **`npm run audit:db` against the live database: `WARNING — 11 passed, 1 warning, 0 failed`**
  (05:52 UTC, 119.5ms total). All 9 ledger checks and all 3 audit-chain checks executed against
  real data; the sole warning is `money-account-balances-consistent` reporting "No Money Accounts
  are configured yet — nothing to verify," which is the documented informational case, not a
  defect. The audit chain verified 776 rows, sequence 1 through 776, no gaps, unbroken.
  (An earlier run the same morning at 05:42 reported 8 ledger checks; INV-14 landed between the
  two. The timestamp is recorded here precisely because check counts in this document have drifted
  before.)
- **INV-03 confirmed live:** ledger-wide total debits and total credits both equal `0.00`.
- **All 11 `pg_trigger` objects present and enabled** (`tgenabled = 'O'`), across 10 numbered
  triggers, with `tgdeferrable`/`tginitdeferred` true on `trg_1_journal_balance` and
  `trg_4_atomic_reversal` and false on the other eight — exactly as this document describes.
  This settles the long-open question of whether the staged trigger SQL was ever applied
  (audit finding AUD-02 / TR-DB-02, roadmap item 0.1): it was, via the migrations.
- **17 migrations applied**, none rolled back; 38 accounts (24 carrying a semantic `system_role`),
  2 founders.

**These counts are timestamped for a reason.** This repository was under active concurrent change
while this document was being corrected: between 05:42 and 06:0x UTC on 2026-08-17 a ninth ledger
check (INV-14) and a tenth trigger (fiscal period lock, P0009) both landed. Re-derive counts from
`pg_trigger` and `_prisma_migrations` rather than trusting this paragraph if the dates have moved.

**Standing caveat (roadmap item 0.7, not resolved):** the full suite must currently be run with
`--no-file-parallelism` to pass. In parallel, 8-13 tests fail at random. Diagnosed — all test
files share a single development database and interfere with each other — but not yet fixed. The
failures are an isolation artifact, not a verification failure; do not read a parallel-run red as
a ledger finding.

### Superseded status — 2026-07-16 (kept per this project's record-the-supersession convention)

> Everything above has been **built and internally verified**: `npm run typecheck`, `npm run lint`,
> and `npm test` (via `vitest run`) all succeed — 11 DB-independent tests pass, and 67 DB-dependent
> tests across the trigger suites, the invariant suite, the scenario library, and the stress test all
> skip cleanly (not error, not hang) because `isLiveDatabaseAvailable()` correctly detects that no
> live PostgreSQL instance is reachable on this machine (`docker --version` still returns
> "command not found" as of this writing — see the project's Docker resolution notes).
>
> **Not yet run:** any of the 67 skipped DB-dependent tests, `npm run audit:db`, or
> `npm run verify:ledger` against real data — all three require a live database that is not currently
> available in this environment. Both CLI commands were confirmed to load their real configuration
> and fail with an honest, correctly-attributed connection error (not a crash, not a silent success)
> when run against the unreachable database, which is the correct behavior for this state.
>
> Once Docker Desktop is installed and PostgreSQL is running (per the project's established 7-step
> post-install sequence), the outstanding step is: run `npm test`, `RUN_STRESS_TESTS=1 npm test`,
> `npm run audit:db`, and `npm run verify:ledger`, then update this section with the real results.

That outstanding step was completed on **2026-07-17** — Docker Desktop confirmed running, first
migration applied (`b462d5a`), 205 DB tests passed live (`699f962`), Phase 1A frozen as
`v1.0.0-phase-1a`. **This section was not updated then, and stayed wrong for a month** (audit
finding AUD-72). The milestone table in `governance/PROJECT-ROADMAP.md` had recorded the truth the
whole time, which is precisely why two status documents disagreeing is treated here as a defect
rather than a nit.

---

**Last Updated:** 2026-08-17
