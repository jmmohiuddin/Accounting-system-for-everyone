# Document 7 — Implementation Report

**Product:** Nimikh Books (working name), evolving from N-FOS
**Inputs:** Documents 1–6, the _Accounting Made Simple_ source and summary, and the working tree at `a3dcec9`
**Scope of this pass:** Roadmap Phase 0 in full, plus the parts of Phases 2 and 4 that sit on the correctness critical path
**Date:** 2026-08-17

---

## 1. Executive summary

This pass did **not** deliver the MVP. Document 6 sizes the MVP at 34 weeks for 2–3 engineers, and nothing about that estimate turned out to be wrong. What it delivered is the foundation that estimate depends on: **Phase 0 complete**, and the two Phase 2/4 items that every later engine would otherwise have to be rewritten around.

The single most important outcome is not a feature. It is that the project can now state, with evidence, which integrity guarantees are actually enforced — which Document 6 §Phase 0 names as the precondition for every downstream estimate being anything other than a guess.

Three things were found by running the system that no amount of document review would have surfaced:

1. **Every database integrity guarantee was real** — all ten trigger objects were deployed and enabled. The "STAGED SQL, NOT YET APPLIED" header (AUD-02) was simply stale. This was the largest open unknown in the entire document set.
2. **Deferred trigger rejections were being silently swallowed.** Prisma does not throw when a `DEFERRABLE INITIALLY DEFERRED` constraint trigger rejects at COMMIT — it resolves normally. The caller was told the write succeeded while nothing was written. For a financial system this is worse than a crash.
3. **The money-floor trigger cannot, on its own, stop a concurrent double withdrawal.** Both transactions compute the same balance from their own snapshots and both pass. It is `SERIALIZABLE` isolation that aborts the loser. Remove either and the double-spend happens.

Test suite: **1,004 → 1,056 passing, zero failures**, and — for the first time — deterministically so.

---

## 2. Audit findings

### 2.1 Resolved: the guarantees are real (AUD-02, TR-DB-02)

`apps/api/prisma/triggers.sql` described itself as _"STAGED SQL, NOT YET APPLIED … content to be pasted into a real migration later."_ Every integrity guarantee in the system — journal balance, immutability, the equity rule, the money floor, atomic reversal, reference numbering — depended on that step having happened, and no one had checked.

Settled by direct query:

```sql
SELECT t.tgname, c.relname, t.tgdeferrable, t.tginitdeferred, t.tgenabled
  FROM pg_trigger t JOIN pg_class c ON c.oid = t.tgrelid
 WHERE NOT t.tgisinternal;
```

All ten trigger objects present and enabled; `tgdeferrable`/`tginitdeferred` true on exactly Triggers 1 and 4; all eight ERRCODEs raised by applied migrations. The file was a stale artifact, not a pending change. Its header now records the verified truth rather than a false one. It was **not** deleted — roughly a dozen sites cite it as the canonical explanation of why each trigger is shaped as it is, and that reasoning exists nowhere else.

### 2.2 New finding — deferred trigger rejections were swallowed

**Severity: S1.** Not in any audit document, because it is only observable at runtime.

Given an interactive `$transaction` whose callback writes an unbalanced entry and returns normally, PostgreSQL correctly rejects the COMMIT and rolls back. Prisma 5.22 logs `transaction failed to commit` at error level and **does not throw**. `$transaction` resolves with the callback's return value.

Measured directly:

|        | threw?        | persisted? | verdict                                       |
| ------ | ------------- | ---------- | --------------------------------------------- |
| Before | no            | no         | **caller told it SUCCEEDED; nothing written** |
| After  | yes (`P0001`) | no         | caller told it failed; nothing written        |

Blast radius:

- **Trigger 1 (journal balance)** — masked in practice, because `validateLines()` rejects an unbalanced entry in application code first. But the architecture's claim that the trigger is "the actual authority" was false: when it did fire, its verdict was discarded.
- **Trigger 4 (atomic reversal)** — has no application-code equivalent. Unreachable today only because the allocation sweep it guards has no production caller.
- **Everything Document 3 plans next.** T-02 (minimum two lines), T-09 (point-in-time money floor) and T-11 (ownership sums to 100) are all specified as _deferred constraint triggers_. Implemented naively, all three would have been silently non-enforcing.

Fixed once, centrally: `apps/api/src/repositories/shared/serializable-write.ts` forces deferred constraints to evaluate inside the transaction, then restores deferral. All nine Units of Work route through it.

The restore half is not cosmetic. `SET CONSTRAINTS` is transaction-scoped, and leaving the mode IMMEDIATE broke `reverse()` — which posts a reversal and its linked allocation reversal as two statements and depends on Trigger 4 judging the pair only once both exist. The test suite caught this immediately, which is the system working as designed.

### 2.3 New finding — BR-19 alone does not prevent double withdrawal

Writing the concurrency test that had been open since 2026-07-17 (the project's own Phase 1 acceptance criterion #3) established something stronger than the test's pass/fail:

Trigger 3 re-derives the balance with `SELECT SUM(debit) - SUM(credit) … WHERE money_account_id = …`. Under `SERIALIZABLE`, each transaction's snapshot hides the other's uncommitted line, so with a balance of 1,000 and two concurrent withdrawals of 700, **both compute 300 and both pass the floor**. The loser is aborted by SSI detecting the read-write antidependency cycle, with `40001`.

BR-19 is a per-snapshot rule. `SERIALIZABLE` is what makes it a system-wide guarantee. Both are load-bearing; neither is sufficient. This is now written down at the test site.

A second observation fell out: `reference_number_counters` holds a single row that Trigger 6 updates on **every** entry insert. It is a global write mutex for the entire ledger. Correct for gap-freeness, and a real throughput ceiling worth knowing about before it is discovered under load.

### 2.4 Correction — AUD-14 / roadmap 0.12 is a false finding

The audit records a duplicated object key in `client-due-service/due-calculation.ts`. There isn't one. Verified three ways: reading the file, checking all three historical revisions of it, and running a TypeScript-AST duplicate-key scan (sanity-checked against a known-duplicate fixture) across the whole repository — zero duplicate object keys anywhere. TypeScript would also reject one (TS1117). **Recommend striking 0.12 and AUD-14.**

### 2.5 The flaky tests were a harness defect, not test defects

The ~15 intermittently-failing tests were not flaky code. Measured: with file parallelism, 8–13 tests fail and _the failing set changes between runs_; with `--no-file-parallelism`, all 656 pass. Two distinct causes, and the obvious fix only addresses one:

1. **Concurrent contention** — parallel workers competing for the same rows, most sharply the reference-number counter.
2. **Committed pollution** — several suites assert _absolute_ balances, so anything that commits changes another file's expected answer.

This is not hypothetical: it happened during this pass. A diagnostic script committed one 500.00 capital contribution and eight unrelated tests began failing. Sequential execution would have fixed cause 1 and not cause 2.

Fixed with per-worker database isolation: one migrated-and-seeded template per run, cloned per worker via `CREATE DATABASE … TEMPLATE`. Parallelism is retained.

---

## 3. Implementation summary

### Phase 0 — Verify and stabilize · **complete**

| #    | Task                                     | Outcome                                                                                                          |
| ---- | ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| 0.1  | Verify trigger deployment                | **Done.** All 10 objects live and enabled; documented with the query                                             |
| 0.2  | ERRCODE-based error mapping              | **Done.** Both Prisma error shapes captured from live runs; maps by `ERRCODE`, never by message                  |
| 0.3  | Vendor-payment 500→422                   | **Done** as a consequence of 0.2; all 8 triggers asserted to map to 422 against real PostgreSQL                  |
| 0.4  | Missing indexes                          | **Done.** `journal_entries(entry_date)`, `(entry_type)`, `journal_lines(journal_entry_id)`, with proven rollback |
| 0.5  | Wire `computeSystemWideTotals`           | **Done.** INV-03 asserted; proven able to fail                                                                   |
| 0.6  | Concurrent same-location withdrawal test | **Done**, and it changed what we know (§2.3)                                                                     |
| 0.7  | Stabilize flaky tests                    | **Done.** Per-worker DB isolation; three consecutive green runs                                                  |
| 0.8  | CI seed + test type-checking             | **Done.** `prisma db seed` added; typecheck already covered `tsconfig.test.json`                                 |
| 0.9  | Nightly integrity gates                  | **Done.** `.github/workflows/nightly-integrity.yml` runs all four drills                                         |
| 0.10 | Correct stale governance documents       | **Done.** All four corrected, with supersession recorded rather than overwritten                                 |
| 0.11 | Delete dead allocation sweep             | **Not done** — see §7                                                                                            |
| 0.12 | Duplicate object key                     | **Void** — the finding is false (§2.4)                                                                           |

Phase 0's exit criterion — _"the team can state, with evidence, exactly which integrity guarantees are enforced and which are aspirational"_ — is met.

### Phase 2 — Semantic account roles · **core delivered**

The precondition for every later engine (TR-COA-01, AC-039). Closes AUD-27.

- `AccountRole` enum (Document 3's canonical 40, plus 2 marked `[N-FOS]` for registers Document 3 does not model), and `liquidityClass` / `incomeStatementClass` / `cashFlowClass` / `parentAccountId` / `isContra` / `contraOfAccountId` / `isSystem` on `Account`.
- Roles bound **twice, deliberately**: a backfill migration for the existing database, and the seed for every new one. Seeding without roles would leave an engine that cannot resolve a single account — caught by testing a from-scratch migrate+seed, which produced zero roles until the seed was fixed.
- `resolveAccount(role[, ownerId])`, with a startup check (TR-COA-02) that refuses to boot on an unbound role rather than failing the first user who happens to need it.
- **All 16 hard-coded account-code literals removed** from the services (14 enumerated in the audit, plus 2 more found in `report-service`). `grep` for a four-digit literal in `src/services/` now returns only doc-comment prose.

The `report-service` case needed a judgement call rather than a swap: `'3900'` was an _exclusion filter_, not a lookup. Resolving the role would make the whole Profit & Loss fail whenever the role was unbound — failing to produce a report because of an account it is trying to leave out. It became a comparison against `account.systemRole` on rows already fetched, which cannot fail.

### Phase 4 — Fiscal period locking · **enforcement delivered**

Closes AUD-04 and INV-14. `FiscalPeriod` had existed since Phase 1A with nothing in the codebase consulting it — `findContaining()` was written and never called.

- Trigger 10 (N-FOS numbering) = **T-07** (Document 3 numbering), ERRCODE `P0009`. Rejects `CLOSED`/`LOCKED` from every path; `CLOSING` admits only adjusting and closing entries (TR-PER-02).
- `FiscalPeriodStatus` gained `CLOSING` and `CLOSED`; `JournalEntry` gained `isAdjusting` and `isClosing` (FR-141, FR-142).
- INV-14 wired into verification independently (rule R-08), detecting an entry whose `serverCreatedAt` post-dates the period's `lockedAt` — the only _detectable_ form of a temporal invariant.

One deliberate carve-out, documented at three sites: an entry dated outside **every** fiscal period is allowed. TR-PER-01's rule concerns closed and locked periods; only one period is seeded, so rejecting would fail every entry outside the current statutory year — a far larger behavioural change than intended. Revisit when FR-01 generates the period grid.

### Point-in-time balances (TR §5.2, part of AUD-28)

Every `BalanceEngine` method now accepts an optional `asOf`. Optional, so every existing caller keeps its exact meaning. Filters `entryDate`, never `serverCreatedAt` — a June report must include a June entry recorded in July.

---

## 4. Accounting validation

Correctness was checked by provocation, not inspection.

- **Every trigger provoked against real PostgreSQL** and asserted to produce its typed error and a 422 — all eight ERRCODEs, on both Prisma call paths.
- **Every verification check proven able to fail** (rule R-09 / TR-VER-02) by manufacturing the corrupt state under `session_replication_role = replica`. The INV-03 test is the sharpest: it constructs an imbalance the per-entry check _structurally cannot see_ (a line whose `journalEntryId` resolves to nothing), and asserts the per-entry check still passes while the system-wide check fails. That is what proves the new check earns its place rather than duplicating an existing one.
- **Point-in-time balances against hand-computed expectations** across a three-date timeline, including the inclusive boundary, the credit-normal sign convention, and that a sliced trial balance still balances at every point.
- **The full rollback drill**: all 17 migrations apply → roll back → re-apply, with schema snapshots identical before and after and a functional smoke check (balanced entry posts, unbalanced rejected, journal immutable, reference number assigned).
- **Ledger verification**: 9 checks, all PASS. **Audit chain**: 776 rows, unbroken, every hash recomputed. **Backup**: created, restored into a scratch database, reconciled — 33 tables.

The one WARNING in `verify:ledger` is the pre-existing "no money accounts configured yet" branch on an empty development database, not a finding.

---

## 5. Requirement coverage

| Requirement                                                   | Status                                                                |
| ------------------------------------------------------------- | --------------------------------------------------------------------- |
| TR-DB-01 map by ERRCODE, tested against real PostgreSQL       | ✅ Complete                                                           |
| TR-DB-02 resolve the staged-triggers question                 | ✅ Complete                                                           |
| TR-DB-03 deferred triggers where ordering matters             | ✅ Complete, and the Prisma defect that made deferral unsafe is fixed |
| TR-COA-01 no account referenced by code or name               | ✅ Complete in services                                               |
| TR-COA-02 required roles resolve, checked at startup          | ✅ Complete                                                           |
| TR-COA-03 per-owner roles                                     | ✅ Complete at schema level; see the caveat below                     |
| TR-PER-01 no posting into a closed/locked period, DB-enforced | ✅ Complete                                                           |
| TR-PER-02 `CLOSING` admits only adjusting/closing entries     | ✅ Complete                                                           |
| TR-VER-02 every check provably able to fail                   | ✅ Complete                                                           |
| INV-03, INV-14                                                | ✅ Asserted in verification                                           |
| TR §5.2 `asOf` on every balance method                        | ✅ Complete in the engine; reports not yet rebuilt on it              |
| FR-60 Trial Balance as of any date                            | 🟡 Engine ready, report unchanged                                     |
| AC-039 semantic roles                                         | ✅ Complete                                                           |

**A correction to an earlier statement of my own.** I described the two-founder blocker as removed. That was overstated. The _schema_ blocker is gone — three owners can each hold an `OWNER_CAPITAL` account, demonstrated directly, with duplicates still rejected both business-wide and per owner. But `ledger-verification.ts:298` still hard-asserts `founders.length !== 2`, so a third founder would still fail ledger verification. **AUD-51 remains open**; only its schema half is addressed.

Everything in Document 6 Phases 1, 3, 5, 6, 7 and beyond is **untouched**: multi-tenancy, identity and roles, the accrual conversion, the financial statements, Simple Mode's confirmation layer, onboarding, inventory, depreciation, cash flow and ratios.

---

## 6. Technical changes

**Migrations (3, each with reviewed rollback SQL, all proven in the drill)**
`20260817051354_add_journal_performance_indexes` · `20260817052708_semantic_account_roles` · `20260817060000_fiscal_period_lock_enforcement`

**Notable code**

- `src/repositories/shared/serializable-write.ts` — new; the single transaction boundary for all nine Units of Work.
- `src/errors/LedgerErrors.ts` — rewritten to map by ERRCODE; documents both real Prisma error shapes.
- `src/services/account-resolver/` — new; role resolution and the startup coverage check.
- `src/cli/verify-rollback.ts` — the hardcoded migration list now **discovers** migrations from disk and asserts every one has a `rollback.sql`. The old list silently skipped a migration twice in one day, while still printing _"every migration applies, rolls back, and re-applies cleanly."_ A verification tool that reports success while verifying less than it claims is worse than no tool.
- `test/global-setup.ts` — new; per-worker database isolation.

**Deliberate non-changes.** The verification engine's duplicated balance arithmetic (principle A4) was left duplicated. The journal posting service's single-write-gateway shape, the unit-of-work pattern, the counter-table numbering and the design system were all carried forward untouched.

---

## 7. Remaining issues

| #   | Issue                                                                                                                                                                                                                                                                                                                                                                                                                         | Severity                    |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- |
| R-1 | **AUD-51 open** — verification hard-fails unless exactly two founders exist. The schema now permits a third owner; the engine does not.                                                                                                                                                                                                                                                                                       | S1 for multi-owner          |
| R-2 | **Roadmap 0.11 not done** — the dead allocation sweep is still present. It remains callerless and therefore inert, but it is dead code the roadmap says to delete. Deferred because Phase 4's period close is what replaces it, and deleting it first would remove the only worked example of the atomic-reversal path while that trigger's own test depends on it.                                                           | S3                          |
| R-3 | **Two accounts deliberately unbound** — `2400 Corporate Tax Provision` (a provision, not a settled payable; `TAX_PAYABLE` went to the account the engine actually posts to) and `3110`/`3210` Founder Profit Share (no correct target role exists; mapping to `OWNER_DRAWINGS` would invert a sign, since Profit Share is credit-normal and drawings is debit-normal contra-equity). Both are reasoned at the migration site. | S3, resolve at period close |
| R-4 | **`OTHER` account type not retired.** Document 3 requires five types. Coupled to the P&L report, which splits `OTHER` by sign.                                                                                                                                                                                                                                                                                                | S3                          |
| R-5 | **Concurrent test runs collide.** Template and worker database names are fixed, so two suites against one PostgreSQL destroy each other. Fails loudly with a message naming the cause. One run per database is the correct constraint; CI runs one.                                                                                                                                                                           | S4                          |
| R-6 | **Trial Balance and equity statement still not `asOf`-driven.** The engine supports it; the reports were not rebuilt.                                                                                                                                                                                                                                                                                                         | S3                          |
| R-7 | **Dashboard widget count corrected**: 5 of 10 named widgets exist, not 8. AUD-70's claim was wrong in the other direction and has been corrected in the governance document.                                                                                                                                                                                                                                                  | S4                          |

---

## 8. Future enhancements

Outside current scope, and outside the roadmap:

- Replace the single-row reference-number counter with per-year sharding if entry throughput ever matters (§2.3).
- `src/lib/backup.ts` has a hand-maintained `TABLE_RESTORE_ORDER` that cites the migration list as precedent. Same failure mode, same fix.
- Property-based testing for the balance engine's sign conventions — the one place a silent inversion is both easy and expensive.

---

## 9. Production readiness

### **Not Ready** — unchanged in kind, materially improved in confidence.

This is the same verdict Document 5 reached, and this pass did not change the thing that drives it: **the ledger is still cash-basis**. Invoices and bills still never post. AR and AP still carry no balance. No Balance Sheet can be produced from this ledger, correct or otherwise, and three of the four primary financial statements still do not exist.

What did change is that the foundation underneath is now verified rather than assumed:

- Every integrity guarantee is confirmed enforced, and one that was silently _not_ enforced has been fixed.
- No engine can hard-code an account again.
- Closed periods are sealed at the database, so a published statement can be reproducible once there is something worth publishing.
- The test suite is deterministic, so a green run now means something it did not mean this morning.

The honest framing: this pass bought correctness of the base, not completeness of the product. Document 6's critical path is unchanged and its next step is unchanged — **the accrual conversion (Phase 3)**, which remains the highest-risk item in the plan and the one every missing statement sits downstream of.

For the existing single-business deployment, the system is no less usable than it was and is meaningfully more trustworthy. For the multi-tenant product Document 2 describes, Phases 1 and 3 are both still ahead.

---

---

## 10. Second implementation pass (2026-08-17)

Measured at the end of the pass, all re-run rather than quoted:

| Gate              | Result                                                  |
| ----------------- | ------------------------------------------------------- |
| API tests         | **1067 passed · 4 skipped · 0 failed** (127 files)      |
| Web tests         | **1233 passed · 0 failed** (157 files)                  |
| Typecheck         | clean across all workspaces                             |
| Lint              | 0 errors                                                |
| Build             | succeeds                                                |
| `verify:rollback` | PASS — all 21 migrations apply, roll back, and re-apply |

### 10.1 Accounting defects found and fixed

Four defects, each found by running the system rather than reading it. Every one was latent — none had corrupted a ledger — and each would have fired the first time an ordinary transaction took an untested path.

**D-1 · `AccountType.OTHER` split the definition of net income three ways.** The Income Statement counted `OTHER` accounts in net income (`income-statement.ts`, `isReported`), the period close swept only `REVENUE` and `EXPENSE`, and INV-09 in the verification engine shared the _close's_ definition. So a period containing a disposal gain, interest income or other income would publish one net income, move retained earnings by a different one, **pass verification anyway**, and strand a balance that rides forward and compounds every year. INV-15 could not see it either. Fixed by reclassifying 3900 → `EQUITY` and 7100/7200/7300 → `REVENUE`, then retiring the enum value. Evidence the bug was real: the flagship test fails before the fix, with published net income 170,000 against a retained-earnings movement of 110,000. Note `6800 Loss on Asset Disposal` was already `EXPENSE`, so **losses closed correctly all along and only gains stranded** — which is why this read as a policy quirk rather than a bug.

**D-2 · Two equity models could allocate one period's profit twice.** `equity-engine`'s 50/50 sweep and the close's step 3 drained the same Income Summary. Unreachable in practice — no route called it — so a trap rather than a live defect. Retired per PRD §11.6 (see Document 6, Part 8, D-02). Trigger 2's allow-list narrowed from eight entry types to six; the remaining six are load-bearing, and `FORMAL_EQUITY_ADJUSTMENT` in particular is how all four closing entries post.

**D-3 · Asset disposal measured gain or loss against original cost**, not book value (`asset-register.service.ts`). Correct only while accumulated depreciation is zero, which it is today — so it produced right answers now and would have produced silently wrong ones on every disposal the moment depreciation landed, with no test failing. Now derived from book value, reading accumulated depreciation per asset from the ledger via the `sourceType`/`sourceId` origin stamp.

**D-4 · Owner capital deposits were not attributed to the owner.** `money-deposit.service.ts` credited the founder's own Capital account — an owner-scoped account — with **no `founderId` on the line**. The trial balance counted the money, every owner-scoped read left it out, and the owner's capital read low while the books still balanced. Found by the new `owner-attribution-consistent` check, which is the first thing in this system capable of finding it.

### 10.2 What the audits changed about the picture

Four independent audits (PRD, TRD, wireframes/UI-UX, test quality) ran before any of the above. Two findings reframed the work:

- **The dominant gap is missing UI, not missing engines.** Of 147 FRs, 62 were PARTIAL — and **28 of those were "backend built, tested, routed, and unreachable."** Nine spec-complete, fully tested components had zero non-test imports. Period close in particular had live endpoints and no way to reach any of them, because nothing on the wire told a client which fiscal-period ids existed.
- **Test coverage overstated itself in two specific seams.** Four daily business actions would have survived a debit/credit swap: their tests named the account but never the side or the amount, and the shared posting fake never checked that lines balanced. Separately, two of eleven verification checks were self-comparisons that could not fail by construction. Both seams are now closed — and closing the second is what made D-4 findable.

### 10.3 Infrastructure defect worth recording

`test/global-setup.ts` used **fixed** database names and dropped them at the start of every run, so two concurrent runs destroyed each other's databases. This produced 13, then 11, then 33 failures on _unchanged code_, with a different failing set each time. Several failures reported during this pass were phantom, including a "958 passed / 6 failed" baseline that was pure collision noise. Isolation is now per run rather than by convention. **Any measurement taken during that window should be re-taken rather than trusted.**

### 10.4 The unverified-assertion pattern — four instances, and one still open

Four separate defects this pass turned out to be the same defect, and naming it is worth more than any of the individual fixes.

**TypeScript was told an answer instead of asked to check one**, in four places:

| Where                                            | What it hid                                                                                                                |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| `FakeClientRepo.create` — `as Client`            | A missing `paymentTermDays` produced `Invalid Date` on every invoice the fake created, reported as passing tests           |
| `FakeVendorRepo.create` — `as Vendor`            | The same, for every derived bill due date                                                                                  |
| `request<T>()` — `response.json() as Promise<T>` | An API response reshape compiled cleanly while every caller went on typechecking against a shape the server no longer sent |
| (the earlier `as` cast in the same family)       | A required column added to a model with no compile error anywhere                                                          |

The control group matters as much as the instances. The **two allocation-repository fakes are properly typed, with no cast** — and `tsc` flagged both the instant their type widened. Same category of change, opposite outcomes, and the difference is entirely whether the code asserts or declares.

**One of the four is fixed only at the single site where it bit.** `apps/web/src/api/http.ts` ends `request<T>` with `response.json() as Promise<T>`, and **179 SDK functions across `apps/web/src/api/endpoints/` each declare their own return type by hand**. Every one of those is a place where a changed API response fails to compile _nowhere_ and starts lying instead.

This was found the hard way: the credit-limit envelope reshaped a shipped endpoint, and the argument for accepting a breaking change was _"the only consumer is our own web client, so `tsc` enumerates every call site."_ After the reshape, **`tsc` reported nothing at all**. The property that made the change safe was contingent on one hand-maintained line being correct, and it had gone stale silently. Correcting that single line produced the four call-site errors that made the change reviewable.

**Recommended fix, not yet done and deliberately out of this pass's scope:** the durable answer is not editing 179 call sites, it is making `request` verify rather than assert — `packages/shared` already owns the DTOs, so giving them runtime schemas the SDK can parse would make a response-shape change fail at the boundary rather than propagate as a lie. A contract test comparing each route's response schema against its SDK function's declared type is the cheaper interim. Doing neither leaves the API/SDK seam as the one place in this codebase where the compiler is confidently wrong.

### 10.5 Deliberately left alone

Recorded so a later reader does not "fix" them: the closing entries' loss inversion is branchless — it comes from signed-amount helpers, so no hand-written `if` can be backwards; the drawings sign is _derived_ from each account's `debitNormal` flag rather than assumed, because this chart binds `OWNER_DRAWINGS` to credit-normal Profit Share accounts; `readClosingPlan` excludes closing entries so a reopen recomputes the same net income instead of double-counting; and `SUPPRESSED_FROM_TIMELINE` is deliberately empty rather than deleted, because the rule it encodes outlived its only member.

---

**End of Document 7.**

---

## Verification pass

Claims in this document were checked against the running system rather than against the other documents. Two of my own earlier statements were found overstated and corrected here: the two-founder blocker (§5) and the dashboard widget count (§7, R-7). One audit finding was found to be false and is recorded as such (§2.4, AUD-14). Anything a later reader finds still wrong should be added here, not fixed silently.
