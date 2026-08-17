import { Prisma } from '@prisma/client';
import { checkDepreciationWithinCeiling } from '../services/depreciation-service/inv-13.js';
import { computeMoneyAccountBalance, computeSystemWideTotals } from './balance-utils.js';
import type { CheckResult, CheckStatus, VerificationReport } from './types.js';
import { summarize } from './types.js';

/**
 * The Ledger Verification Engine — sixteen independent checks, each its own
 * function, each returning one CheckResult:
 *
 *   1. journal-entries-balanced          — every entry's debits == credits (BR-01)
 *   2. no-orphan-journal-lines           — every line resolves to a real entry
 *   3. no-orphan-references              — every foreign key across the schema
 *      resolves. One function, two of the originally-stated requirements
 *      ("no orphan records exist" and "every UUID reference is valid") —
 *      they are the same LEFT JOIN sweep under two names, so splitting
 *      them would duplicate the query, not add coverage.
 *   4. reference-numbers-valid           — JE-YYYY-NNNNNN, and unique
 *   5. cash-ties-to-money-locations      — GL cash and Money Location cash are
 *                                          the same money (INV-10)
 *   6. owner-attribution-consistent      — every owner-equity line agrees with
 *                                          its own account about whose it is
 *   7. no-negative-cash                  — no money location below zero (BR-19)
 *   8. system-wide-debits-equal-credits  — ledger-wide total debit == total
 *                                          credit (INV-03)
 *   9. accounting-equation-holds         — Assets = Liabilities + Equity +
 *                                          unclosed earnings (INV-02, GAC-02)
 *  10. system-roles-on-coherent-types    — every semantic role sits on the type
 *                                          its meaning requires
 *  11. no-postings-into-locked-periods    — nothing was written into a period
 *                                          after it was sealed (INV-14)
 *  12. temporary-accounts-zero-after-close — every revenue, expense and
 *                                          drawings account is zero for a
 *                                          closed period (INV-15)
 *  13. retained-earnings-roll-forward     — for a closed period, the change in
 *                                          retained earnings equals net income
 *                                          less distributions (INV-09)
 *  14. report-basis-correctly-applied     — a cash-basis report can be produced
 *                                          from this ledger without double-
 *                                          counting or losing money (INV-18)
 *  15. cash-flow-ties-to-cash            — the Cash Flow Statement's ending
 *                                          cash equals cash on the Balance
 *                                          Sheet equals the sum of the money
 *                                          locations. INV-10's THIRD leg
 *                                          (TR-RPT-02)
 *  16. depreciation-within-ceiling       — no asset has been depreciated past
 *                                          cost less salvage (INV-13). Reads
 *                                          the LEDGER side per asset, from
 *                                          the sourceType/sourceId stamp, and
 *                                          the REGISTER side from the Asset
 *                                          row. Nothing ties the two, so a
 *                                          hand-posted entry or a double-
 *                                          posted reversal fails it
 *
 * The count above is load-bearing, not decoration: it said "eight" while
 * only seven ran for the whole of Phase 1A, and the missing one was the
 * headline invariant (INV-03). INV-18 was the same story for longer: it is
 * named in Document 3's own invariant table, and a repository-wide search
 * found three comments referring to it and no code at all. Anyone adding or removing a check edits
 * this list and runLedgerVerification's array together, or the comment
 * starts lying again.
 *
 * Checks 5 and 6 previously occupied their slots with names they did not
 * earn — "Every Money Account balance equals the sum of its Journal Lines"
 * and "Every Founder Equity balance equals the journal-derived balance".
 * Both compared a Prisma aggregate against a raw SQL SUM over THE SAME ROWS
 * OF THE SAME TABLE, so the only defect either could report was PostgreSQL's
 * `SUM` disagreeing with itself. A check that cannot fail is worse than a
 * missing one: it occupies the slot where the real check would go and
 * reports PASS forever. Both now compare two genuinely independent
 * derivations; see each function's own header. R-09 / TR-VER-02 is the rule
 * — every check ships with a manufactured-corruption test that drives it to
 * FAIL, and a check nobody can make fail does not ship.
 *
 * This is defense-in-depth: the database triggers (authored by hand inside
 * the applied migrations; prisma/triggers.sql is the reference copy of the
 * reasoning) are supposed to make several of these violations
 * impossible to write in the first place. This engine doesn't trust that —
 * it re-verifies from the data itself, so a bug in a trigger, a manual
 * intervention, or a future migration mistake would be caught here even if
 * the write-time defenses somehow failed.
 *
 * Typed against Prisma.TransactionClient (see balance-utils.ts's header)
 * so the Financial Invariant Test Suite can run this same engine inside a
 * not-yet-committed test transaction against deliberately-corrupted data.
 */

type QueryClient = Prisma.TransactionClient;

async function timed(fn: () => Promise<Omit<CheckResult, 'durationMs'>>): Promise<CheckResult> {
  const start = performance.now();
  const result = await fn();
  return { ...result, durationMs: performance.now() - start };
}

// ── 1. Every Journal Entry is balanced ──────────────────────────────────
// Trigger 1 (BR-01) enforces this at commit time for every entry going
// forward. This check re-derives it independently for every entry that
// currently exists, in one query, rather than trusting the trigger ran.
async function checkJournalEntriesBalanced(prisma: QueryClient): Promise<CheckResult> {
  return timed(async () => {
    const unbalanced = await prisma.$queryRaw<
      {
        id: string;
        reference_number: string;
        total_debit: Prisma.Decimal;
        total_credit: Prisma.Decimal;
      }[]
    >`
      SELECT je.id, je.reference_number,
             COALESCE(SUM(jl.debit), 0)::numeric(18,2) AS total_debit,
             COALESCE(SUM(jl.credit), 0)::numeric(18,2) AS total_credit
      FROM journal_entries je
      LEFT JOIN journal_lines jl ON jl.journal_entry_id = je.id
      GROUP BY je.id, je.reference_number
      HAVING COALESCE(SUM(jl.debit), 0) <> COALESCE(SUM(jl.credit), 0)
    `;

    if (unbalanced.length > 0) {
      return {
        id: 'journal-entries-balanced',
        name: 'Every Journal Entry is balanced (BR-01)',
        status: 'FAIL',
        message: `${unbalanced.length} journal entr${unbalanced.length === 1 ? 'y is' : 'ies are'} unbalanced — Trigger 1 should make this impossible; this is a serious finding.`,
        details: unbalanced,
      };
    }
    return {
      id: 'journal-entries-balanced',
      name: 'Every Journal Entry is balanced (BR-01)',
      status: 'PASS',
      message: 'All journal entries have equal total debits and credits.',
    };
  });
}

// ── 2. Every Journal Line belongs to a valid Journal Entry ──────────────
async function checkNoOrphanJournalLines(prisma: QueryClient): Promise<CheckResult> {
  return timed(async () => {
    const orphans = await prisma.$queryRaw<{ id: string }[]>`
      SELECT jl.id FROM journal_lines jl
      LEFT JOIN journal_entries je ON je.id = jl.journal_entry_id
      WHERE je.id IS NULL
    `;
    if (orphans.length > 0) {
      return {
        id: 'no-orphan-journal-lines',
        name: 'Every Journal Line belongs to a valid Journal Entry',
        status: 'FAIL',
        message: `${orphans.length} journal line(s) reference a journal entry that does not exist.`,
        details: orphans,
      };
    }
    return {
      id: 'no-orphan-journal-lines',
      name: 'Every Journal Line belongs to a valid Journal Entry',
      status: 'PASS',
      message: 'Every journal line resolves to a real journal entry.',
    };
  });
}

// ── 3. No orphan records / every UUID reference is valid ────────────────
// Every foreign key across the schema, checked explicitly rather than
// trusted to the FK constraints alone (the constraints prevent NEW
// orphans; this proves none exist, including any that might predate a
// constraint or survive a manual intervention).
async function checkNoOrphanReferences(prisma: QueryClient): Promise<CheckResult> {
  return timed(async () => {
    const findings: { relation: string; orphanCount: number }[] = [];

    const checks: { relation: string; query: Promise<{ id: string }[]> }[] = [
      {
        relation: 'journal_lines.account_id -> accounts.id',
        query: prisma.$queryRaw`
          SELECT jl.id FROM journal_lines jl
          LEFT JOIN accounts a ON a.id = jl.account_id
          WHERE a.id IS NULL
        `,
      },
      {
        relation: 'journal_lines.money_account_id -> money_accounts.id',
        query: prisma.$queryRaw`
          SELECT jl.id FROM journal_lines jl
          LEFT JOIN money_accounts ma ON ma.id = jl.money_account_id
          WHERE jl.money_account_id IS NOT NULL AND ma.id IS NULL
        `,
      },
      {
        relation: 'journal_lines.founder_id -> founders.id',
        query: prisma.$queryRaw`
          SELECT jl.id FROM journal_lines jl
          LEFT JOIN founders f ON f.id = jl.founder_id
          WHERE jl.founder_id IS NOT NULL AND f.id IS NULL
        `,
      },
      {
        relation: 'journal_entries.created_by_founder_id -> founders.id',
        query: prisma.$queryRaw`
          SELECT je.id FROM journal_entries je
          LEFT JOIN founders f ON f.id = je.created_by_founder_id
          WHERE f.id IS NULL
        `,
      },
      {
        relation: 'journal_entries.reversal_of_entry_id -> journal_entries.id',
        query: prisma.$queryRaw`
          SELECT je.id FROM journal_entries je
          LEFT JOIN journal_entries orig ON orig.id = je.reversal_of_entry_id
          WHERE je.reversal_of_entry_id IS NOT NULL AND orig.id IS NULL
        `,
      },
      {
        relation: 'journal_entries.source_entry_id -> journal_entries.id',
        query: prisma.$queryRaw`
          SELECT je.id FROM journal_entries je
          LEFT JOIN journal_entries src ON src.id = je.source_entry_id
          WHERE je.source_entry_id IS NOT NULL AND src.id IS NULL
        `,
      },
      {
        relation: 'accounts.founder_id -> founders.id',
        query: prisma.$queryRaw`
          SELECT a.id FROM accounts a
          LEFT JOIN founders f ON f.id = a.founder_id
          WHERE a.founder_id IS NOT NULL AND f.id IS NULL
        `,
      },
    ];

    for (const c of checks) {
      const rows = await c.query;
      if (rows.length > 0) findings.push({ relation: c.relation, orphanCount: rows.length });
    }

    if (findings.length > 0) {
      return {
        id: 'no-orphan-references',
        name: 'No orphan records exist / every UUID reference is valid',
        status: 'FAIL',
        message: `${findings.length} relation(s) have dangling references.`,
        details: findings,
      };
    }
    return {
      id: 'no-orphan-references',
      name: 'No orphan records exist / every UUID reference is valid',
      status: 'PASS',
      message: 'Every foreign key across the schema resolves to a real row.',
    };
  });
}

// ── 4. Every Journal Entry has a valid reference number ─────────────────
async function checkReferenceNumbers(prisma: QueryClient): Promise<CheckResult> {
  return timed(async () => {
    const malformed = await prisma.$queryRaw<{ id: string; reference_number: string }[]>`
      SELECT id, reference_number FROM journal_entries
      WHERE reference_number !~ '^JE-[0-9]{4}-[0-9]{6}$'
    `;
    const duplicates = await prisma.$queryRaw<{ reference_number: string; count: bigint }[]>`
      SELECT reference_number, COUNT(*) AS count FROM journal_entries
      GROUP BY reference_number HAVING COUNT(*) > 1
    `;

    if (malformed.length > 0 || duplicates.length > 0) {
      return {
        id: 'reference-numbers-valid',
        name: 'Every Journal Entry has a valid, unique reference number',
        status: 'FAIL',
        message: `${malformed.length} malformed, ${duplicates.length} duplicated reference number(s) — Trigger 6 and the unique constraint should make this impossible.`,
        details: { malformed, duplicates },
      };
    }
    return {
      id: 'reference-numbers-valid',
      name: 'Every Journal Entry has a valid, unique reference number',
      status: 'PASS',
      message: 'Every reference number matches JE-YYYY-NNNNNN and is unique.',
    };
  });
}

/**
 * INV-10 — cash in the General Ledger equals cash in the Money Locations.
 *
 * ── What this replaced, and why ────────────────────────────────────────
 *
 * This slot used to hold a check named "Every Money Account balance equals
 * the sum of its Journal Lines" that COULD NOT FAIL. There is no cached
 * balance column on `MoneyAccount`, so there was nothing to reconcile the
 * journal against; it compared `prisma.journalLine.aggregate({_sum})` with
 * a raw `SELECT SUM(debit) - SUM(credit)` over THE SAME ROWS OF THE SAME
 * TABLE. The only defect it could ever report is PostgreSQL's `SUM`
 * disagreeing with itself. It had a PASS test and no FAIL test, which is
 * the symptom rather than the disease — R-09 and TR-VER-02 require every
 * check to be provably able to fail, and this one was unfalsifiable by
 * construction, not by omission.
 *
 * ── The two genuinely independent derivations ─────────────────────────
 *
 * Every taka of cash is recorded TWICE, in two different columns, written
 * by two different concerns of the posting path:
 *
 *   - `journal_lines.account_id` → a General Ledger account whose semantic
 *     role is CASH, BANK or MOBILE_WALLET. This is what the Balance Sheet
 *     reads.
 *   - `journal_lines.money_account_id` → the physical money location the
 *     taka actually sits in. This is what "how much is in the bank" reads,
 *     and what Trigger 3's BR-19 floor is enforced against.
 *
 * Nothing in the database ties the two together. A line may debit `1100
 * Bank` and carry no `money_account_id`, or carry one while posting to a
 * non-cash account. Either produces cash that exists on one view and not
 * the other — the Balance Sheet showing money the founder cannot find, or
 * a money location holding money the accounts do not know about.
 *
 * ── What is actually asserted ─────────────────────────────────────────
 *
 * That the two row sets are THE SAME SET. The amounts are then equal
 * necessarily, not coincidentally, so comparing the two totals would be
 * one more tautology — they are reported as diagnostics, to say how much
 * is adrift, never as the test. The test is the symmetric difference.
 */
async function checkCashTiesToMoneyLocations(prisma: QueryClient): Promise<CheckResult> {
  return timed(async () => {
    const id = 'cash-ties-to-money-locations';
    const name = 'Cash in the General Ledger equals cash in the Money Locations (INV-10)';

    // Half one: a line sitting on a cash/bank/wallet GL account that is
    // attributed to no money location. The Balance Sheet counts it; the
    // "where is my money" view cannot see it.
    const unlocated = await prisma.$queryRaw<
      { id: string; code: string; account_name: string; amount: Prisma.Decimal }[]
    >`
      SELECT jl.id,
             a.code,
             a.name AS account_name,
             (jl.debit - jl.credit)::numeric(18,2) AS amount
        FROM journal_lines jl
        JOIN accounts a ON a.id = jl.account_id
       WHERE a.system_role::text IN ('CASH', 'BANK', 'MOBILE_WALLET')
         AND jl.money_account_id IS NULL
       ORDER BY a.code
    `;

    // Half two: a line attributed to a money location while posting to an
    // account that is not a cash account at all. The money location counts
    // it; no Balance Sheet cash line ever will.
    const misattributed = await prisma.$queryRaw<
      { id: string; code: string; account_name: string; amount: Prisma.Decimal }[]
    >`
      SELECT jl.id,
             a.code,
             a.name AS account_name,
             (jl.debit - jl.credit)::numeric(18,2) AS amount
        FROM journal_lines jl
        JOIN accounts a ON a.id = jl.account_id
       WHERE jl.money_account_id IS NOT NULL
         AND (a.system_role IS NULL
              OR a.system_role::text NOT IN ('CASH', 'BANK', 'MOBILE_WALLET'))
       ORDER BY a.code
    `;

    // Diagnostics only — see the header. Reported so a failure says HOW
    // MUCH is adrift and in which direction, never relied on as the test.
    const [totals] = await prisma.$queryRaw<
      { ledger_cash: Prisma.Decimal; located_cash: Prisma.Decimal }[]
    >`
      SELECT COALESCE(SUM(CASE WHEN a.system_role::text IN ('CASH', 'BANK', 'MOBILE_WALLET')
                               THEN jl.debit - jl.credit END), 0)::numeric(18,2) AS ledger_cash,
             COALESCE(SUM(CASE WHEN jl.money_account_id IS NOT NULL
                               THEN jl.debit - jl.credit END), 0)::numeric(18,2) AS located_cash
        FROM journal_lines jl
        JOIN accounts a ON a.id = jl.account_id
    `;
    const ledgerCash = totals?.ledger_cash ?? new Prisma.Decimal(0);
    const locatedCash = totals?.located_cash ?? new Prisma.Decimal(0);

    const describe = (row: { code: string; account_name: string; amount: Prisma.Decimal }) =>
      `${row.code} ${row.account_name} (${row.amount.toFixed(2)})`;

    if (unlocated.length > 0 || misattributed.length > 0) {
      const parts: string[] = [];
      if (unlocated.length > 0) {
        parts.push(
          `${unlocated.length} cash line(s) are attributed to no money location: ` +
            `${unlocated.slice(0, 10).map(describe).join(', ')} — the Balance Sheet counts this ` +
            'money and no money location holds it.',
        );
      }
      if (misattributed.length > 0) {
        parts.push(
          `${misattributed.length} line(s) name a money location while posting to a non-cash ` +
            `account: ${misattributed.slice(0, 10).map(describe).join(', ')} — a money location ` +
            'holds this money and no Balance Sheet cash line reports it.',
        );
      }
      return {
        id,
        name,
        status: 'FAIL' as CheckStatus,
        message:
          `${parts.join(' ')} Ledger cash ${ledgerCash.toFixed(2)}, located cash ` +
          `${locatedCash.toFixed(2)}.`,
        details: {
          ledgerCash: ledgerCash.toFixed(2),
          locatedCash: locatedCash.toFixed(2),
          unlocated: unlocated.map((row) => ({
            lineId: row.id,
            code: row.code,
            name: row.account_name,
            amount: row.amount.toFixed(2),
          })),
          misattributed: misattributed.map((row) => ({
            lineId: row.id,
            code: row.code,
            name: row.account_name,
            amount: row.amount.toFixed(2),
          })),
        },
      };
    }

    return {
      id,
      name,
      status: 'PASS' as CheckStatus,
      message: `Every cash line is attributed to a money location and every located line sits on a cash account; both views agree at ${ledgerCash.toFixed(2)}.`,
    };
  });
}

/**
 * Every owner-equity line is attributed to the owner whose account it hits.
 *
 * ── What this replaced, and why ────────────────────────────────────────
 *
 * This slot used to hold "Every Founder Equity balance equals the
 * journal-derived balance", and it could not fail either. Its substantive
 * body compared `prisma.journalLine.aggregate({_sum})` against a raw
 * `SELECT SUM(...)` over the same rows of the same table — the same
 * tautology as the money-account check next door, since there is no stored
 * equity balance for a journal-derived one to disagree with.
 *
 * Its only reachable FAIL was a guard clause counting founders, so the one
 * test that drove it to FAIL exercised the founder count and never touched
 * the equity comparison at all. Equity drift is precisely what the check
 * was named for, and nothing established that it would notice any.
 *
 * ── The two genuinely independent derivations ─────────────────────────
 *
 * A founder-equity line records its owner TWICE:
 *
 *   - `accounts.founder_id` — whose Capital or Profit Share account this
 *     is. Balance Engine's `getFounderEquity` resolves equity this way.
 *   - `journal_lines.founder_id` — the per-line owner dimension. schema.prisma
 *     states the invariant outright: "always equal to the referenced
 *     Account's own founderId when present", kept as its own column
 *     "so founder-scoped queries never need a join."
 *
 * That denormalisation is the whole risk. Because the column exists so
 * queries can SKIP the join, a line whose two owner columns disagree is
 * counted for one founder by an account-scoped read and for another by a
 * founder-scoped read — two screens in this product reporting different
 * owners' equity from the same posting, with no error anywhere. Nothing in
 * the database enforces the agreement; the invariant was written down in a
 * schema comment and never checked.
 *
 * ── TR-VER-03: no two-founder assumption ──────────────────────────────
 *
 * The old guard FAILED THE ENTIRE NIGHTLY RUN for any business that did not
 * have exactly two founders, citing Architecture SEC-01. That is removed.
 * A verification engine must report on the books it is given, not refuse
 * the books for having the wrong number of owners — and a business with one
 * owner, or three, has a perfectly checkable ledger. The check below is
 * owner-count agnostic: it asks whether each line agrees with its own
 * account, which is a question with the same meaning at any number.
 */
async function checkOwnerAttributionConsistent(prisma: QueryClient): Promise<CheckResult> {
  return timed(async () => {
    const id = 'owner-attribution-consistent';
    const name = "Every owner-equity line is attributed to that account's own owner";

    // Half one: the two columns name DIFFERENT owners. An account-scoped
    // read credits one founder, a founder-scoped read credits the other.
    const mismatched = await prisma.$queryRaw<
      {
        line_id: string;
        code: string;
        account_name: string;
        line_owner: string | null;
        account_owner: string | null;
        amount: Prisma.Decimal;
      }[]
    >`
      SELECT jl.id                AS line_id,
             a.code,
             a.name               AS account_name,
             lf.name              AS line_owner,
             af.name              AS account_owner,
             (jl.credit - jl.debit)::numeric(18,2) AS amount
        FROM journal_lines jl
        JOIN accounts a       ON a.id = jl.account_id
        LEFT JOIN founders lf ON lf.id = jl.founder_id
        LEFT JOIN founders af ON af.id = a.founder_id
       WHERE jl.founder_id IS NOT NULL
         AND jl.founder_id IS DISTINCT FROM a.founder_id
       ORDER BY a.code
    `;

    // Half two: the line carries no owner at all while sitting on an
    // owner's account. Invisible to every founder-scoped query — the
    // owner's own equity screen simply omits it.
    const unattributed = await prisma.$queryRaw<
      {
        line_id: string;
        code: string;
        account_name: string;
        account_owner: string | null;
        amount: Prisma.Decimal;
      }[]
    >`
      SELECT jl.id                AS line_id,
             a.code,
             a.name               AS account_name,
             af.name              AS account_owner,
             (jl.credit - jl.debit)::numeric(18,2) AS amount
        FROM journal_lines jl
        JOIN accounts a       ON a.id = jl.account_id
        LEFT JOIN founders af ON af.id = a.founder_id
       WHERE a.founder_id IS NOT NULL
         AND jl.founder_id IS NULL
       ORDER BY a.code
    `;

    if (mismatched.length > 0 || unattributed.length > 0) {
      const parts: string[] = [];
      if (mismatched.length > 0) {
        parts.push(
          `${mismatched.length} line(s) name one owner while posting to another owner's ` +
            'account: ' +
            mismatched
              .slice(0, 10)
              .map(
                (row) =>
                  `${row.code} ${row.account_name} belongs to ${row.account_owner ?? 'nobody'} ` +
                  `but the line is tagged ${row.line_owner ?? 'nobody'} (${row.amount.toFixed(2)})`,
              )
              .join('; ') +
            '. An account-scoped read and an owner-scoped read of this posting credit different ' +
            'people.',
        );
      }
      if (unattributed.length > 0) {
        parts.push(
          `${unattributed.length} line(s) on an owner's account carry no owner: ` +
            unattributed
              .slice(0, 10)
              .map(
                (row) =>
                  `${row.code} ${row.account_name} (${row.amount.toFixed(2)}, account belongs to ${row.account_owner ?? 'nobody'})`,
              )
              .join('; ') +
            ' — every owner-scoped query omits this money.',
        );
      }
      return {
        id,
        name,
        status: 'FAIL' as CheckStatus,
        message: parts.join(' '),
        details: {
          mismatched: mismatched.map((row) => ({
            lineId: row.line_id,
            code: row.code,
            name: row.account_name,
            lineOwner: row.line_owner,
            accountOwner: row.account_owner,
            amount: row.amount.toFixed(2),
          })),
          unattributed: unattributed.map((row) => ({
            lineId: row.line_id,
            code: row.code,
            name: row.account_name,
            accountOwner: row.account_owner,
            amount: row.amount.toFixed(2),
          })),
        },
      };
    }

    const [counts] = await prisma.$queryRaw<{ owner_lines: bigint }[]>`
      SELECT COUNT(*) AS owner_lines
        FROM journal_lines jl
        JOIN accounts a ON a.id = jl.account_id
       WHERE a.founder_id IS NOT NULL OR jl.founder_id IS NOT NULL
    `;
    const ownerLines = Number(counts?.owner_lines ?? 0n);

    return {
      id,
      name,
      status: 'PASS' as CheckStatus,
      message:
        ownerLines === 0
          ? 'No owner-equity lines have been posted yet — nothing to verify.'
          : `All ${ownerLines} owner-equity line(s) agree with their own account about whose equity they are.`,
    };
  });
}

// ── 7. No negative cash unless explicitly allowed by policy ─────────────
// Trigger 3 (BR-19) should make a negative Money Location balance
// impossible to write. This independently re-derives every balance and
// checks the floor directly.
//
// The check name keeps the requirement's "unless explicitly allowed by
// policy" clause, but the code is unconditional, and deliberately so.
// This used to read an `overdraft_allowed` Policy row and downgrade a
// negative balance to a WARNING when it was true — a branch nothing could
// ever reach: that key is not in prisma/seed.ts's policy set, and
// PolicyRepository is read-only (findAll/findByKey, no writer anywhere in
// the service layer or the routes), so no supported action can bring it
// into existence. Worse, it pre-empted the wrong design: BR-19 states V1
// has no overdraft concept at all, and when overdraft does arrive it is
// specified as a per-Money-Location flag carrying a limit (PRD FR-22),
// not one global boolean that would excuse every location at once. A
// stray policy row must therefore never soften a BR-19 violation — the
// Financial Invariant Test Suite asserts exactly that.
async function checkNoNegativeCash(prisma: QueryClient): Promise<CheckResult> {
  return timed(async () => {
    const accounts = await prisma.moneyAccount.findMany({ where: { archivedAt: null } });
    const negative: { moneyAccountId: string; name: string; balance: string }[] = [];

    for (const acc of accounts) {
      const balance = await computeMoneyAccountBalance(prisma, acc.id);
      if (balance.value.isNegative()) {
        negative.push({
          moneyAccountId: acc.id,
          name: acc.name,
          balance: balance.value.toString(),
        });
      }
    }

    if (negative.length > 0) {
      return {
        id: 'no-negative-cash',
        name: 'No negative cash unless explicitly allowed by policy',
        status: 'FAIL',
        message: `${negative.length} money account(s) are negative and V1 has no overdraft concept (BR-19) — Trigger 3 should make this impossible.`,
        details: negative,
      };
    }
    return {
      id: 'no-negative-cash',
      name: 'No negative cash unless explicitly allowed by policy',
      status: 'PASS',
      message: 'No money account is negative.',
    };
  });
}

// ── 8. Across the whole ledger, total debits equal total credits ────────
// INV-03 (Domain Map §4, from AC-076) — the headline invariant, and the
// one the Trial Balance's footer rests on. Check 1 proves every entry
// balances individually, which implies this transitively, so it is fair
// to ask what this adds: check 1 GROUPs journal_lines BY journal entry,
// which means any line that does not join to an entry contributes to no
// group and is silently excluded from its arithmetic. A line orphaned
// from its entry (check 2's finding), or a row that arrived outside the
// journal path entirely, can therefore skew the ledger's totals while
// check 1 still reports PASS. This sums the whole journal_lines table
// with no grouping and no join, so nothing can sit outside the sum, and
// asserts the invariant directly rather than leaving it inferred from a
// different check's success.
/**
 * INV-14 — no posting is accepted into a locked fiscal period.
 *
 * INV-14 is a TEMPORAL property ("no posting is *accepted* into a locked
 * period"), not a state property, so it cannot be checked by asking which
 * entries sit inside a locked period — entries posted legitimately BEFORE
 * the lock sit there too, and always will.
 *
 * What is detectable, and is exactly the violation: an entry whose
 * `serverCreatedAt` is LATER than the period's own `lockedAt`, while its
 * `entryDate` falls inside that period. That row can only exist if a write
 * got in after the period was sealed — which is either a trigger that was
 * missing (the state before Trigger 10 existed, AUD-04), a trigger that was
 * disabled, or a direct database intervention.
 *
 * `serverCreatedAt` is the right clock precisely because it is server-
 * assigned and not client-supplied (Architecture AT-07); `entryDate` is
 * backdatable and would prove nothing.
 *
 * Written against raw SQL, and deliberately NOT sharing the production
 * period lookup — principle A4: verification re-derives independently, so a
 * bug in the production path cannot hide behind itself.
 */
async function checkNoPostingsIntoLockedPeriods(prisma: QueryClient): Promise<CheckResult> {
  return timed(async () => {
    const offenders = await prisma.$queryRaw<
      {
        entry_id: string;
        reference_number: string;
        entry_date: Date;
        server_created_at: Date;
        period_id: string;
        locked_at: Date;
        status: string;
      }[]
    >`
      SELECT je.id            AS entry_id,
             je.reference_number,
             je.entry_date,
             je.server_created_at,
             fp.id            AS period_id,
             fp.locked_at,
             fp.status::text  AS status
        FROM journal_entries je
        JOIN fiscal_periods fp
          ON je.entry_date >= fp.period_start
         AND je.entry_date <= fp.period_end
       WHERE fp.status::text IN ('CLOSED', 'LOCKED')
         AND fp.locked_at IS NOT NULL
         AND je.server_created_at > fp.locked_at
       ORDER BY je.server_created_at
    `;

    if (offenders.length > 0) {
      return {
        id: 'no-postings-into-locked-periods',
        name: 'No journal entry was posted into a closed or locked fiscal period (INV-14)',
        status: 'FAIL',
        message: `${offenders.length} journal entr${offenders.length === 1 ? 'y was' : 'ies were'} written into a closed or locked period AFTER it was sealed — the statements published for that period are no longer reproducible.`,
        details: {
          offenders: offenders.map((o) => ({
            entryId: o.entry_id,
            referenceNumber: o.reference_number,
            entryDate: o.entry_date,
            serverCreatedAt: o.server_created_at,
            periodId: o.period_id,
            periodStatus: o.status,
            periodLockedAt: o.locked_at,
          })),
        },
      };
    }
    return {
      id: 'no-postings-into-locked-periods',
      name: 'No journal entry was posted into a closed or locked fiscal period (INV-14)',
      status: 'PASS',
      message: 'No journal entry was written into a period after that period was sealed.',
    };
  });
}

/**
 * INV-15 — after closing, every temporary account has a zero balance in the
 * closed period. Plus, separately, Income Summary.
 *
 * The Income Summary half is not an afterthought and must not be folded in:
 * Income Summary is not a revenue, expense or drawings account — it is typed
 * EQUITY (TRD §4.3), so it sits OUTSIDE the set INV-15 sweeps, and a
 * clearing balance stranded in it passes INV-15 completely. TR-CLO-01 calls
 * that out as one of the few ways a close can look successful and be wrong,
 * which is why it gets its own query and its own line in the failure message
 * rather than being counted as one more temporary account. That query is
 * keyed on the ROLE, so it kept working unchanged when the account was
 * retyped from the retired `OTHER` to EQUITY.
 *
 * Conversely, gains and non-operating income (7100/7200/7300) ARE inside the
 * swept set now, because they are typed REVENUE. While they were `OTHER`
 * they were in neither set: the close never closed them and this check never
 * looked at them, so a gain on disposal was published as profit, stranded in
 * its account, and carried forward into the next year — with INV-09 passing
 * throughout because it re-derived net income the close's way rather than
 * the statement's. That is the failure this predicate and INV-09's now share
 * a definition to prevent.
 *
 * "Zero" is the one balance question that needs no normal-balance
 * convention — SUM(debit) - SUM(credit) is zero exactly when the account is
 * flat, whichever side it normally sits on. So this check derives no sign
 * convention at all, which is one fewer place for it to disagree with the
 * production engine (A4: this module never imports Balance Engine).
 *
 * Scoped to CLOSED and LOCKED periods only. An OPEN or CLOSING period is
 * SUPPOSED to have live revenue and expense balances; asserting zero there
 * would fail every period that has not been closed yet, which is all of
 * them most of the time.
 */
async function checkTemporaryAccountsZeroAfterClose(prisma: QueryClient): Promise<CheckResult> {
  return timed(async () => {
    const id = 'temporary-accounts-zero-after-close';
    const name = 'Every temporary account is zero for a closed period (INV-15, TR-CLO-01)';

    const closedPeriods = await prisma.$queryRaw<{ count: bigint }[]>`
      SELECT COUNT(*) AS count FROM fiscal_periods WHERE status::text IN ('CLOSED', 'LOCKED')
    `;
    const closedCount = Number(closedPeriods[0]?.count ?? 0n);
    if (closedCount === 0) {
      return {
        id,
        name,
        status: 'PASS' as CheckStatus,
        message: 'No fiscal period has been closed yet — nothing to verify.',
      };
    }

    // Temporary accounts: revenue, expense, and every owner's drawings
    // account. Identified by TYPE and by semantic ROLE, never by code
    // (TR-COA-01) — a business must be able to renumber its whole chart
    // without this check quietly stopping to find anything.
    //
    // `type IN ('REVENUE','EXPENSE')` is deliberately the SAME predicate the
    // close sweeps by and the Income Statement reports on. Three copies of
    // one definition is the A4 arrangement — each derived independently so a
    // bug in one is caught by the others — and it only works while they
    // describe the same set. They did not, while `OTHER` existed.
    const outstanding = await prisma.$queryRaw<
      {
        period_id: string;
        period_start: Date;
        period_end: Date;
        code: string;
        account_name: string;
        movement: Prisma.Decimal;
      }[]
    >`
      SELECT fp.id            AS period_id,
             fp.period_start,
             fp.period_end,
             a.code,
             a.name           AS account_name,
             (SUM(jl.debit) - SUM(jl.credit))::numeric(18,2) AS movement
        FROM fiscal_periods fp
        JOIN journal_entries je
          ON je.entry_date >= fp.period_start
         AND je.entry_date <= fp.period_end
        JOIN journal_lines jl ON jl.journal_entry_id = je.id
        JOIN accounts a       ON a.id = jl.account_id
       WHERE fp.status::text IN ('CLOSED', 'LOCKED')
         AND (a.type::text IN ('REVENUE', 'EXPENSE') OR a.system_role::text = 'OWNER_DRAWINGS')
       GROUP BY fp.id, fp.period_start, fp.period_end, a.code, a.name
      HAVING SUM(jl.debit) - SUM(jl.credit) <> 0
       ORDER BY fp.period_start, a.code
    `;

    const clearingLeftovers = await prisma.$queryRaw<
      {
        period_id: string;
        period_start: Date;
        period_end: Date;
        code: string;
        account_name: string;
        movement: Prisma.Decimal;
      }[]
    >`
      SELECT fp.id            AS period_id,
             fp.period_start,
             fp.period_end,
             a.code,
             a.name           AS account_name,
             (SUM(jl.debit) - SUM(jl.credit))::numeric(18,2) AS movement
        FROM fiscal_periods fp
        JOIN journal_entries je
          ON je.entry_date >= fp.period_start
         AND je.entry_date <= fp.period_end
        JOIN journal_lines jl ON jl.journal_entry_id = je.id
        JOIN accounts a       ON a.id = jl.account_id
       WHERE fp.status::text IN ('CLOSED', 'LOCKED')
         AND a.system_role::text = 'INCOME_SUMMARY'
       GROUP BY fp.id, fp.period_start, fp.period_end, a.code, a.name
      HAVING SUM(jl.debit) - SUM(jl.credit) <> 0
       ORDER BY fp.period_start, a.code
    `;

    const describe = (row: { code: string; account_name: string; movement: Prisma.Decimal }) =>
      `${row.code} ${row.account_name} (${row.movement.toFixed(2)})`;

    if (outstanding.length > 0 || clearingLeftovers.length > 0) {
      const parts: string[] = [];
      if (outstanding.length > 0) {
        parts.push(
          `${outstanding.length} temporary account balance(s) survived the close: ${outstanding.map(describe).join(', ')}.`,
        );
      }
      if (clearingLeftovers.length > 0) {
        parts.push(
          `Income Summary did not clear: ${clearingLeftovers.map(describe).join(', ')} — a clearing account that quietly retains a balance is one of the few ways a close can look successful and be wrong.`,
        );
      }
      return {
        id,
        name,
        status: 'FAIL' as CheckStatus,
        message: parts.join(' '),
        details: {
          temporaryAccounts: outstanding.map((row) => ({
            periodId: row.period_id,
            periodStart: row.period_start,
            periodEnd: row.period_end,
            code: row.code,
            name: row.account_name,
            movement: row.movement.toFixed(2),
          })),
          incomeSummary: clearingLeftovers.map((row) => ({
            periodId: row.period_id,
            code: row.code,
            name: row.account_name,
            movement: row.movement.toFixed(2),
          })),
        },
      };
    }

    return {
      id,
      name,
      status: 'PASS' as CheckStatus,
      message: `Every revenue, expense and drawings account — and Income Summary — is zero across ${closedCount} closed period(s).`,
    };
  });
}

/**
 * INV-09 — for a closed period, the change in retained earnings equals net
 * income LESS distributions.
 *
 *     ΔRetained Earnings = Net Income − Distributions
 *
 * equivalently, Net Income = ΔRetained Earnings + Distributions.
 *
 * THE DIRECTION IS THE WHOLE CHECK. Stated the other way round — "net income
 * equals the change in retained earnings less distributions" — it is false
 * for any period with a distribution, and an earlier draft of this project's
 * own documents said exactly that. Wired up in that direction, this check
 * would REJECT a correct close and pass an incorrect one, which is worse
 * than not having it. There is a test with a non-zero distribution
 * specifically because a zero-distribution test cannot tell the two
 * statements apart.
 *
 * Net income and distributions are re-derived from the NON-CLOSING entries
 * of the period, which is what makes the check answerable after the close
 * has already zeroed those accounts. The change in retained earnings is
 * taken over ALL entries in the period, closing ones included — the close is
 * how retained earnings is supposed to move.
 *
 * Signs are spelled out per account family in the SQL rather than derived
 * from a shared helper, deliberately (A4): this module re-derives every
 * invariant independently and must never import the production balance
 * engine, or a bug in the sign convention would hide behind itself.
 */
async function checkRetainedEarningsRollForward(prisma: QueryClient): Promise<CheckResult> {
  return timed(async () => {
    const id = 'retained-earnings-roll-forward';
    const name =
      'For a closed period, change in retained earnings equals net income less distributions (INV-09)';

    const rows = await prisma.$queryRaw<
      {
        period_id: string;
        period_start: Date;
        period_end: Date;
        revenue: Prisma.Decimal;
        expense: Prisma.Decimal;
        distributions: Prisma.Decimal;
        retained_earnings_change: Prisma.Decimal;
      }[]
    >`
      SELECT fp.id           AS period_id,
             fp.period_start,
             fp.period_end,
             -- Revenue is credit-normal: a period's revenue is credits less debits.
             --
             -- EVERY revenue account, operating or not. Gains on disposal,
             -- interest income and other income are REVENUE (TRD 4.3), and
             -- they are inside this sum for the same reason they are inside
             -- the close's sweep: net income here has to be the SAME net
             -- income the Income Statement published, or this check compares
             -- retained earnings against a profit figure nobody ever saw.
             -- It did exactly that while those accounts were typed OTHER --
             -- this sum and the close both excluded them, so the two agreed
             -- with each other and the check PASSED on books where the
             -- published profit and the equity movement differed by the gain.
             COALESCE(SUM(CASE WHEN NOT je.is_closing AND a.type::text = 'REVENUE'
                               THEN jl.credit - jl.debit END), 0)::numeric(18,2) AS revenue,
             -- Expense is debit-normal: debits less credits.
             COALESCE(SUM(CASE WHEN NOT je.is_closing AND a.type::text = 'EXPENSE'
                               THEN jl.debit - jl.credit END), 0)::numeric(18,2) AS expense,
             -- A distribution DEBITS the owner's drawings account, whichever
             -- side that account normally sits on -- which is why this reads
             -- debit less credit and does not consult the account's type at
             -- all. N-FOS binds OWNER_DRAWINGS to the per-founder Profit
             -- Share accounts, which are CREDIT-normal, the opposite of the
             -- textbook contra-equity Drawings account; assuming either
             -- convention would invert this figure under the other.
             COALESCE(SUM(CASE WHEN NOT je.is_closing AND a.system_role::text = 'OWNER_DRAWINGS'
                               THEN jl.debit - jl.credit END), 0)::numeric(18,2) AS distributions,
             -- Retained Earnings is credit-normal, and this one counts the
             -- closing entries: they are how it is SUPPOSED to move.
             COALESCE(SUM(CASE WHEN a.system_role::text = 'RETAINED_EARNINGS'
                               THEN jl.credit - jl.debit END), 0)::numeric(18,2)
               AS retained_earnings_change
        FROM fiscal_periods fp
        LEFT JOIN journal_entries je
               ON je.entry_date >= fp.period_start
              AND je.entry_date <= fp.period_end
        LEFT JOIN journal_lines jl ON jl.journal_entry_id = je.id
        LEFT JOIN accounts a       ON a.id = jl.account_id
       WHERE fp.status::text IN ('CLOSED', 'LOCKED')
       GROUP BY fp.id, fp.period_start, fp.period_end
       ORDER BY fp.period_start
    `;

    if (rows.length === 0) {
      return {
        id,
        name,
        status: 'PASS' as CheckStatus,
        message: 'No fiscal period has been closed yet — nothing to verify.',
      };
    }

    const offenders = rows
      .map((row) => {
        const netIncome = row.revenue.minus(row.expense);
        // The identity, in the only direction that is true.
        const expected = netIncome.minus(row.distributions);
        return {
          periodId: row.period_id,
          periodStart: row.period_start,
          periodEnd: row.period_end,
          netIncome: netIncome.toFixed(2),
          distributions: row.distributions.toFixed(2),
          expectedChange: expected.toFixed(2),
          actualChange: row.retained_earnings_change.toFixed(2),
          difference: row.retained_earnings_change.minus(expected).toFixed(2),
          ok: row.retained_earnings_change.equals(expected),
        };
      })
      .filter((row) => !row.ok);

    if (offenders.length > 0) {
      return {
        id,
        name,
        status: 'FAIL' as CheckStatus,
        message:
          `${offenders.length} closed period(s) do not roll retained earnings forward correctly: ` +
          offenders
            .map(
              (o) =>
                `${o.periodStart.toISOString().slice(0, 10)}–${o.periodEnd.toISOString().slice(0, 10)}: ` +
                `retained earnings moved ${o.actualChange}, but net income ${o.netIncome} less ` +
                `distributions ${o.distributions} is ${o.expectedChange} (off by ${o.difference})`,
            )
            .join('; '),
        details: offenders,
      };
    }

    return {
      id,
      name,
      status: 'PASS' as CheckStatus,
      message: `All ${rows.length} closed period(s) satisfy ΔRetained Earnings = Net Income − Distributions exactly.`,
    };
  });
}

/**
 * INV-02 — the accounting equation (GAC-02).
 *
 *     Assets = Liabilities + Equity + (Revenue − Expenses)
 *
 * The trailing term is not a fudge: it is the earnings no period close has
 * moved into equity yet. Stated as bare `A = L + E` the equation is false
 * on any ledger with an open period, which is a ledger most of the time.
 *
 * ── WHAT THIS DOES AND DOES NOT ADD OVER INV-03 ───────────────────────
 *
 * Stated plainly, because overstating it would be the same sin the two
 * tautological checks above committed. Write each account's balance in its
 * own normal direction: debit-normal (ASSET, EXPENSE) is D−C, credit-normal
 * (LIABILITY, EQUITY, REVENUE) is C−D. Then
 *
 *     A + X  =  Σ over debit-normal accounts of (D − C)
 *     L+E+R  =  Σ over credit-normal accounts of (C − D)
 *
 * and their difference is exactly ΣD − ΣC over every line. So on a ledger
 * where every line joins to a live account, this equation is ALGEBRAICALLY
 * EQUIVALENT to INV-03 and cannot fail while INV-03 passes. It is not an
 * independent arithmetic check and must not be sold as one.
 *
 * It earns its place for two other reasons:
 *
 *  1. It fails where INV-03 passes when a line's account cannot be joined —
 *     the account row is gone, or its type is not one of the five. INV-03
 *     never touches `accounts`, so it happily balances a ledger whose lines
 *     point at nothing. Check 3 finds the orphan; this says what it did to
 *     the statements.
 *  2. It is the equation GAC-02 promises, reported in the terms a reader
 *     checks it in. A failure names the section, not just a delta — which
 *     is the difference between "the books are off by 4,000" and "assets
 *     are off by 4,000 against liabilities and equity".
 *
 * The classification failure a reclassification actually risks — an account
 * on a type its semantic role contradicts — is NOT catchable here, for the
 * reason the algebra above gives: moving an account between types moves it
 * between both sides at once and the identity survives. That needs a
 * different question, and it gets its own check
 * (`checkSystemRolesOnCoherentTypes`) rather than being smuggled in here.
 *
 * Re-derived from raw SQL over `journal_lines` joined to `accounts` (A4):
 * this module never imports Balance Engine, and it must never call the
 * report service. The Balance Sheet computes its own `equation` footer, but
 * a tie-out a report computes about its own output cannot catch a bug in
 * that report, and it only ever runs when someone asks for the report.
 */
async function checkAccountingEquation(prisma: QueryClient): Promise<CheckResult> {
  return timed(async () => {
    const id = 'accounting-equation-holds';
    const name = 'Assets = Liabilities + Equity + unclosed earnings (INV-02, GAC-02)';

    const [totals] = await prisma.$queryRaw<
      {
        assets: Prisma.Decimal;
        liabilities: Prisma.Decimal;
        equity: Prisma.Decimal;
        revenue: Prisma.Decimal;
        expenses: Prisma.Decimal;
        lines_total: bigint;
        lines_joined: bigint;
      }[]
    >`
      SELECT COALESCE(SUM(CASE WHEN a.type::text = 'ASSET'
                               THEN jl.debit - jl.credit END), 0)::numeric(18,2) AS assets,
             COALESCE(SUM(CASE WHEN a.type::text = 'LIABILITY'
                               THEN jl.credit - jl.debit END), 0)::numeric(18,2) AS liabilities,
             COALESCE(SUM(CASE WHEN a.type::text = 'EQUITY'
                               THEN jl.credit - jl.debit END), 0)::numeric(18,2) AS equity,
             COALESCE(SUM(CASE WHEN a.type::text = 'REVENUE'
                               THEN jl.credit - jl.debit END), 0)::numeric(18,2) AS revenue,
             COALESCE(SUM(CASE WHEN a.type::text = 'EXPENSE'
                               THEN jl.debit - jl.credit END), 0)::numeric(18,2) AS expenses,
             COUNT(*)                                    AS lines_total,
             COUNT(a.id)                                 AS lines_joined
        FROM journal_lines jl
        LEFT JOIN accounts a ON a.id = jl.account_id
    `;

    const assets = totals?.assets ?? new Prisma.Decimal(0);
    const liabilities = totals?.liabilities ?? new Prisma.Decimal(0);
    const equity = totals?.equity ?? new Prisma.Decimal(0);
    const revenue = totals?.revenue ?? new Prisma.Decimal(0);
    const expenses = totals?.expenses ?? new Prisma.Decimal(0);
    // LEFT JOIN, then count the joined side: a line whose account has
    // vanished is counted by `lines_total` and not by `lines_joined`, which
    // is what lets this report the cause rather than only the symptom.
    const unjoined = Number(totals?.lines_total ?? 0n) - Number(totals?.lines_joined ?? 0n);

    const unclosedEarnings = revenue.minus(expenses);
    const rightHandSide = liabilities.plus(equity).plus(unclosedEarnings);
    const difference = assets.minus(rightHandSide);

    const details = {
      assets: assets.toFixed(2),
      liabilities: liabilities.toFixed(2),
      equity: equity.toFixed(2),
      revenue: revenue.toFixed(2),
      expenses: expenses.toFixed(2),
      unclosedEarnings: unclosedEarnings.toFixed(2),
      liabilitiesEquityAndEarnings: rightHandSide.toFixed(2),
      difference: difference.toFixed(2),
      linesWithNoAccount: unjoined,
    };

    if (!difference.isZero()) {
      return {
        id,
        name,
        status: 'FAIL' as CheckStatus,
        message:
          `Assets ${assets.toFixed(2)} do not equal liabilities ${liabilities.toFixed(2)} plus ` +
          `equity ${equity.toFixed(2)} plus unclosed earnings ${unclosedEarnings.toFixed(2)} ` +
          `(= ${rightHandSide.toFixed(2)}) — off by ${difference.toFixed(2)}.` +
          (unjoined > 0
            ? ` ${unjoined} journal line(s) reference an account that does not exist, which is ` +
              'enough on its own to explain this: the money is on the ledger and on no statement.'
            : ' Every line resolves to a real account, so this is a genuine imbalance rather ' +
              'than a missing account — no statement derived from this ledger can be trusted.'),
        details,
      };
    }

    return {
      id,
      name,
      status: 'PASS' as CheckStatus,
      message:
        `Assets ${assets.toFixed(2)} = liabilities ${liabilities.toFixed(2)} + equity ` +
        `${equity.toFixed(2)} + unclosed earnings ${unclosedEarnings.toFixed(2)}, exactly.`,
      details,
    };
  });
}

/**
 * Every semantic role sits on a type its own meaning allows.
 *
 * ── Why this is a separate check from INV-02 ──────────────────────────
 *
 * This is the one that catches a botched reclassification, and INV-02
 * cannot: moving an account from one type to another moves it between both
 * sides of the equation at once, so the equation survives the mistake
 * silently. INV-03 is equally blind. The books balance perfectly and the
 * wrong accounts are on the wrong statements.
 *
 * The failures this makes impossible to ship unnoticed are concrete:
 *
 *  - `INCOME_SUMMARY` typed REVENUE — the close would sweep its own
 *    clearing account into itself. It must be EQUITY (TRD §4.3).
 *  - `GAIN_ON_DISPOSAL` / `OTHER_INCOME` / `INTEREST_INCOME` typed anything
 *    but REVENUE — the close does not sweep them, so a gain is published as
 *    profit and never reaches equity, and it compounds forward every year.
 *    That is not hypothetical: it was the live state of this ledger until
 *    migration 20260817110000, and both INV-09 and INV-15 passed throughout.
 *  - `RETAINED_EARNINGS` typed REVENUE — it would be closed into itself.
 *  - a cash role on a non-ASSET type — cash would leave the Balance Sheet's
 *    asset section while still being spendable.
 *
 * Expressed as role → permitted type, in one table, because the mapping IS
 * the accounting content. A role whose type is not listed is not checked
 * rather than guessed at: an unlisted role is one nobody has thought about,
 * and inventing a rule for it here would be this check asserting something
 * no requirement says.
 */
const ROLE_REQUIRED_TYPE: Record<string, string> = {
  // Money must stay an asset, or it leaves the Balance Sheet.
  CASH: 'ASSET',
  BANK: 'ASSET',
  MOBILE_WALLET: 'ASSET',
  ACCOUNTS_RECEIVABLE: 'ASSET',
  PREPAID_EXPENSE: 'ASSET',
  ACCRUED_REVENUE: 'ASSET',
  FIXED_ASSET: 'ASSET',
  DUE_FROM_OWNERS: 'ASSET',

  ACCOUNTS_PAYABLE: 'LIABILITY',
  ACCRUED_LIABILITY: 'LIABILITY',
  UNEARNED_REVENUE: 'LIABILITY',
  NOTES_PAYABLE: 'LIABILITY',
  INTEREST_PAYABLE: 'LIABILITY',
  TAX_PAYABLE: 'LIABILITY',

  // Permanent equity. INCOME_SUMMARY is EQUITY precisely so the close's
  // `type IN (REVENUE, EXPENSE)` sweep does not pick up the account it
  // clears THROUGH.
  RETAINED_EARNINGS: 'EQUITY',
  INCOME_SUMMARY: 'EQUITY',
  OPENING_BALANCE_SUSPENSE: 'EQUITY',
  OWNER_CAPITAL: 'EQUITY',
  OWNER_DRAWINGS: 'EQUITY',

  // Earnings of the period — REVENUE is what makes the close sweep them.
  SALES_REVENUE: 'REVENUE',
  SALES_RETURNS: 'REVENUE',
  SALES_DISCOUNTS: 'REVENUE',
  OTHER_INCOME: 'REVENUE',
  INTEREST_INCOME: 'REVENUE',
  GAIN_ON_DISPOSAL: 'REVENUE',

  // Costs of the period.
  COST_OF_GOODS_SOLD: 'EXPENSE',
  DEPRECIATION_EXPENSE: 'EXPENSE',
  BAD_DEBT_EXPENSE: 'EXPENSE',
  INTEREST_EXPENSE: 'EXPENSE',
  LOSS_ON_DISPOSAL: 'EXPENSE',
  OFFICE_EXPENSE: 'EXPENSE',
};

async function checkSystemRolesOnCoherentTypes(prisma: QueryClient): Promise<CheckResult> {
  return timed(async () => {
    const id = 'system-roles-on-coherent-types';
    const name = 'Every semantic account role sits on the account type its meaning requires';

    const accounts = await prisma.account.findMany({
      where: { systemRole: { not: null } },
      select: { code: true, name: true, type: true, systemRole: true },
      orderBy: { code: 'asc' },
    });

    const offenders = accounts
      .map((account) => ({
        code: account.code,
        name: account.name,
        role: account.systemRole as string,
        actualType: account.type as string,
        requiredType: ROLE_REQUIRED_TYPE[account.systemRole as string],
      }))
      .filter((row) => row.requiredType !== undefined && row.requiredType !== row.actualType);

    if (offenders.length > 0) {
      return {
        id,
        name,
        status: 'FAIL' as CheckStatus,
        message:
          `${offenders.length} account(s) carry a role their type contradicts: ` +
          offenders
            .map(
              (row) =>
                `${row.code} ${row.name} is ${row.role} but typed ${row.actualType} (must be ${row.requiredType})`,
            )
            .join('; ') +
          '. The ledger will still balance with these in place — which is why nothing else ' +
          'catches them; what breaks is which statement each account appears on, and whether ' +
          'the period close sweeps it into equity.',
        details: offenders,
      };
    }

    const checked = accounts.filter(
      (a) => ROLE_REQUIRED_TYPE[a.systemRole as string] !== undefined,
    ).length;
    return {
      id,
      name,
      status: 'PASS' as CheckStatus,
      message: `All ${checked} role-bound account(s) sit on the type their role requires.`,
    };
  });
}

async function checkSystemWideDebitsEqualCredits(prisma: QueryClient): Promise<CheckResult> {
  return timed(async () => {
    const { totalDebit, totalCredit } = await computeSystemWideTotals(prisma);
    const difference = totalDebit.minus(totalCredit);

    if (!difference.isZero()) {
      return {
        id: 'system-wide-debits-equal-credits',
        name: 'Across the whole ledger, total debits equal total credits (INV-03)',
        status: 'FAIL',
        message: `Ledger-wide total debit ${totalDebit.toFixed(2)} does not equal total credit ${totalCredit.toFixed(2)} (off by ${difference.toFixed(2)}) — no report derived from this ledger can be trusted while that holds.`,
        details: {
          totalDebit: totalDebit.toFixed(2),
          totalCredit: totalCredit.toFixed(2),
          difference: difference.toFixed(2),
        },
      };
    }
    return {
      id: 'system-wide-debits-equal-credits',
      name: 'Across the whole ledger, total debits equal total credits (INV-03)',
      status: 'PASS',
      message: `Ledger-wide total debits and total credits both equal ${totalDebit.toFixed(2)}.`,
    };
  });
}

/**
 * ── 14. INV-18 — the report basis is correctly applied ──────────────────
 *
 * TR-RPT-03 defines a cash-basis report as a FILTER over the accrual ledger:
 * the recognition entries (an invoice issued, a bill recorded) are removed,
 * and the settlements (a receipt, a payment) are added back at the date the
 * money moved, against the accounts the recognition used.
 *
 * That mechanism has exactly two ways to go wrong, and each of them produces
 * a WRONG NUMBER ON A PUBLISHED REPORT with nothing anywhere to point at:
 *
 *   1. A SETTLEMENT THAT IS NOT REMOVED IS COUNTED TWICE. The filter removes
 *      receipt and payment entries by their `source_type` stamp and then adds
 *      their amounts back. An entry whose stamp is missing or wrong survives
 *      the filter AND gets added back, so cash-basis income overstates by the
 *      whole receipt. Nothing about the ledger is corrupt — every entry
 *      balances, the trial balance ties — so no other check here can see it.
 *
 *   2. A SETTLEMENT WHOSE RECOGNITION POSTED NO INCOME OR COST ACCOUNT
 *      CANNOT BE ATTRIBUTED. Cash arrived against an invoice that never
 *      reached the ledger, so there is no revenue account to put it on and
 *      the cash basis reports less income than the business received.
 *
 * ── Why this is a LEDGER check and not a report test ────────────────────
 *
 * Both defects live in the DATA, not in the reporting code: a correct report
 * engine reading a book with an unstamped receipt still produces the wrong
 * figure. A unit test over the report cannot find them, because it supplies
 * its own fixtures. This is exactly the class of thing the verification
 * engine exists for.
 *
 * ── A4: deliberately not sharing code with production ───────────────────
 *
 * The source-type list below is written out again, in SQL, rather than
 * imported from `report-service/basis/cash-basis-lens.ts`. If the check
 * imported the production list, then a source type wrongly classified there
 * would be wrongly classified here too and the check would agree with the
 * bug. Two independent statements of the same rule is the whole point; the
 * duplication is the mechanism, not an oversight.
 */
async function checkReportBasisCorrectlyApplied(prisma: QueryClient): Promise<CheckResult> {
  return timed(async () => {
    const name =
      'A cash-basis report can be produced from this ledger without double-counting or losing money (INV-18)';

    // Limb 1. Every receipt and payment entry must carry the stamp that
    // takes it OUT of a cash-basis read, because its amount is added back
    // separately. Written against the subledger tables — which is what
    // "there is a receipt here" actually means — rather than against the
    // stamp itself, so a wrong stamp cannot hide the row it is wrong about.
    const unstamped = await prisma.$queryRaw<
      { id: string; kind: string; source_type: string | null; entry_date: Date }[]
    >`
      SELECT je.id, 'RECEIPT' AS kind, je.source_type, je.entry_date
        FROM receipts r
        JOIN journal_entries je ON je.id = r.journal_entry_id
       WHERE je.source_type IS DISTINCT FROM 'RECEIPT'
      UNION ALL
      SELECT je.id, 'PAYMENT' AS kind, je.source_type, je.entry_date
        FROM payments p
        JOIN journal_entries je ON je.id = p.journal_entry_id
       WHERE je.source_type IS DISTINCT FROM 'PAYMENT'
       ORDER BY entry_date
    `;

    // Limb 2. Every SETTLED invoice and bill must have a recognition entry
    // carrying at least one income or cost line, or the money that settled
    // it has no account to land on. Only settled ones: an unsettled invoice
    // contributes nothing to a cash basis, so an unposted one is a different
    // (and already covered) problem.
    const unattributable = await prisma.$queryRaw<{ id: string; kind: string; number: string }[]>`
      SELECT i.id, 'INVOICE' AS kind, i.invoice_number AS number
        FROM invoices i
       WHERE EXISTS (SELECT 1 FROM receipts r WHERE r.invoice_id = i.id)
         AND NOT EXISTS (
               SELECT 1
                 FROM journal_lines jl
                 JOIN accounts a ON a.id = jl.account_id
                WHERE jl.journal_entry_id = i.journal_entry_id
                  AND a.type = 'REVENUE'
             )
      UNION ALL
      SELECT b.id, 'BILL' AS kind, b.bill_number AS number
        FROM bills b
       WHERE EXISTS (SELECT 1 FROM payments p WHERE p.bill_id = b.id)
         AND NOT EXISTS (
               SELECT 1
                 FROM journal_lines jl
                 JOIN accounts a ON a.id = jl.account_id
                WHERE jl.journal_entry_id = b.journal_entry_id
                  AND a.type = 'EXPENSE'
             )
    `;

    if (unstamped.length === 0 && unattributable.length === 0) {
      return {
        id: 'report-basis-correctly-applied',
        name,
        status: 'PASS' as CheckStatus,
        message:
          'Every receipt and payment is marked as a settlement, so a cash-basis report removes ' +
          'it before adding its amount back; and every settled sale and purchase reaches an ' +
          'income or cost account, so that amount has somewhere to land.',
      };
    }

    const problems: string[] = [];
    if (unstamped.length > 0) {
      problems.push(
        `${unstamped.length} settlement(s) would be counted twice on a cash basis — once as ` +
          'themselves and once as the amount added back: ' +
          unstamped
            .map((row) => `${row.kind} entry ${row.id} (marked "${row.source_type ?? 'nothing'}")`)
            .join(', '),
      );
    }
    if (unattributable.length > 0) {
      problems.push(
        `${unattributable.length} settled sale(s) or purchase(s) reach no income or cost ` +
          'account, so money that moved cannot be reported on a cash basis: ' +
          unattributable.map((row) => `${row.kind} ${row.number}`).join(', '),
      );
    }

    return {
      id: 'report-basis-correctly-applied',
      name,
      status: 'FAIL' as CheckStatus,
      message: problems.join(' '),
      details: { unstamped, unattributable },
    };
  });
}

/**
 * ── 15. INV-10's THIRD leg — TR-RPT-02 ──────────────────────────────────
 *
 * The requirement, in full: "Ending cash on the Cash Flow Statement, cash on
 * the Balance Sheet, and the sum of money-location balances must all be
 * equal."
 *
 * Two of those three have been asserted against each other since the
 * statements landed — check 5 above compares the General Ledger's cash
 * against the money locations, and `balance-sheet.ts` carries the same
 * comparison in its own footer. The THIRD was never asked, for the honest
 * reason that no Cash Flow Statement existed. INV-10 has been a two-way
 * tie-out wearing a three-way requirement's name; this closes it.
 *
 * ── The third derivation, and why it is a third one ────────────────────
 *
 * A cash flow statement's ending cash is its beginning cash plus the
 * sections. Run since inception, beginning cash is zero, so ending cash IS
 * the sum of the sections — and the sections are built from the OTHER SIDE
 * of every entry that touched cash: for each such entry, each non-cash leg's
 * `credit − debit`, classified by that leg's account.
 *
 * So this walks the counter-accounts, where check 5 walks the cash accounts
 * and the money-location column. Three columns, three traversals, one
 * figure. They agree only because every entry balances (BR-01) — which is
 * exactly the assumption this engine exists not to take on trust, and the
 * reason the check is not a restatement of check 1: an unbalanced cash entry
 * is reported by check 1 as a broken entry, and here as the Cash Flow
 * Statement and the Balance Sheet publishing different amounts of cash. A
 * reader needs to be told the second thing.
 *
 * ── A4: written out again rather than imported ─────────────────────────
 *
 * The role list and the apportionment rule are restated in SQL below rather
 * than imported from `report-service/cash-flow/*`. If this check called the
 * report service it would agree with any bug in it — including the one that
 * matters most, a cash account left out of `CASH_ROLES`, which would make
 * the report and the check wrong in the same direction and the tie-out pass.
 * The duplication is the mechanism, not an oversight.
 *
 * ── Why unclassified movement is a WARNING and not a failure ───────────
 *
 * An account with no `cash_flow_class` does not make the totals disagree —
 * the statement carries an explicit unclassified section precisely so that
 * nothing is ever dropped, and the arithmetic above holds regardless. What
 * it does mean is that the statement cannot say WHICH ACTIVITY that money
 * belonged to, which is a real reduction in what the report can tell a
 * reader and not a corruption of the ledger. Two accounts in the seeded
 * chart are deliberately unclassified and can legitimately face cash — the
 * opening-balance suspense account most obviously — so failing on this
 * would fire on any book that recorded an opening balance, and a check that
 * fails on correct data trains its reader to ignore it.
 */
async function checkCashFlowTiesToCash(prisma: QueryClient): Promise<CheckResult> {
  return timed(async () => {
    const id = 'cash-flow-ties-to-cash';
    const name =
      "The Cash Flow Statement's ending cash, the Balance Sheet's cash and the money locations " +
      'all agree (INV-10, TR-RPT-02)';

    const [totals] = await prisma.$queryRaw<
      {
        ledger_cash: Prisma.Decimal;
        located_cash: Prisma.Decimal;
        flow_cash: Prisma.Decimal;
      }[]
    >`
      WITH cash_entries AS (
        SELECT DISTINCT jl.journal_entry_id
          FROM journal_lines jl
          JOIN accounts a ON a.id = jl.account_id
         WHERE a.system_role::text IN ('CASH', 'BANK', 'MOBILE_WALLET')
      ),
      positions AS (
        SELECT
          COALESCE(SUM(CASE WHEN a.system_role::text IN ('CASH', 'BANK', 'MOBILE_WALLET')
                            THEN jl.debit - jl.credit END), 0)::numeric(18,2) AS ledger_cash,
          COALESCE(SUM(CASE WHEN jl.money_account_id IS NOT NULL
                            THEN jl.debit - jl.credit END), 0)::numeric(18,2) AS located_cash
          FROM journal_lines jl
          JOIN accounts a ON a.id = jl.account_id
      ),
      flows AS (
        SELECT COALESCE(SUM(jl.credit - jl.debit), 0)::numeric(18,2) AS flow_cash
          FROM journal_lines jl
          JOIN accounts a ON a.id = jl.account_id
          JOIN cash_entries ce ON ce.journal_entry_id = jl.journal_entry_id
         WHERE a.system_role IS NULL
            OR a.system_role::text NOT IN ('CASH', 'BANK', 'MOBILE_WALLET')
      )
      SELECT positions.ledger_cash, positions.located_cash, flows.flow_cash
        FROM positions, flows
    `;

    const ledgerCash = totals?.ledger_cash ?? new Prisma.Decimal(0);
    const locatedCash = totals?.located_cash ?? new Prisma.Decimal(0);
    const flowCash = totals?.flow_cash ?? new Prisma.Decimal(0);

    // Every account that faced cash and carries no activity classification.
    // The cash accounts themselves are excluded: they are the statement's
    // SUBJECT, which is why the backfill migration left all three of them
    // unclassified on purpose.
    const unclassified = await prisma.$queryRaw<
      { code: string; account_name: string; amount: Prisma.Decimal }[]
    >`
      WITH cash_entries AS (
        SELECT DISTINCT jl.journal_entry_id
          FROM journal_lines jl
          JOIN accounts a ON a.id = jl.account_id
         WHERE a.system_role::text IN ('CASH', 'BANK', 'MOBILE_WALLET')
      )
      SELECT a.code,
             a.name AS account_name,
             COALESCE(SUM(jl.credit - jl.debit), 0)::numeric(18,2) AS amount
        FROM journal_lines jl
        JOIN accounts a ON a.id = jl.account_id
        JOIN cash_entries ce ON ce.journal_entry_id = jl.journal_entry_id
       WHERE a.cash_flow_class IS NULL
         AND (a.system_role IS NULL
              OR a.system_role::text NOT IN ('CASH', 'BANK', 'MOBILE_WALLET'))
       GROUP BY a.code, a.name
      HAVING COALESCE(SUM(jl.credit - jl.debit), 0) <> 0
       ORDER BY a.code
    `;

    const details = {
      cashFlowStatementEndingCash: flowCash.toFixed(2),
      balanceSheetCash: ledgerCash.toFixed(2),
      moneyLocationTotal: locatedCash.toFixed(2),
      unclassified: unclassified.map((row) => ({
        code: row.code,
        name: row.account_name,
        amount: row.amount.toFixed(2),
      })),
    };

    if (!flowCash.equals(ledgerCash) || !ledgerCash.equals(locatedCash)) {
      return {
        id,
        name,
        status: 'FAIL' as CheckStatus,
        message:
          'The three views of cash do not agree. A Cash Flow Statement run over the whole ledger ' +
          `would end on ${flowCash.toFixed(2)}, the Balance Sheet's cash accounts hold ` +
          `${ledgerCash.toFixed(2)}, and the money locations add up to ` +
          `${locatedCash.toFixed(2)}. Two statements published side by side would show different ` +
          'amounts of the same money. Do not rely on either until this is resolved.',
        details,
      };
    }

    if (unclassified.length > 0) {
      // ── Why this message carries no figures and no account numbers ────
      //
      // A WARNING is the one status the Verification Report shows a user
      // VERBATIM: `verification-report-service` answers PASS and FAIL from
      // its plain-language table and deliberately answers a WARNING with the
      // engine's own message, because the reassuring prose would not be
      // true. This check is also the one most likely to warn in ordinary
      // use — an opening balance faces an account that is a plug rather than
      // an activity — so the sentence is written to GAC-06 here, at source,
      // rather than left to a table entry that would never be reached.
      //
      // Accounts are named, never numbered; the amounts stay in `details`,
      // where the engineer-facing report and the CLI can still read them.
      const named = unclassified
        .slice(0, 10)
        .map((row) => row.account_name)
        .join(', ');
      return {
        id,
        name,
        status: 'WARNING' as CheckStatus,
        message:
          'All three ways of working out what you hold agree, so no money is missing. But some ' +
          'money moved against accounts that have never been told which kind of activity they ' +
          `belong to — ${named} — so it is shown apart from the three sections of the Cash Flow ` +
          'Statement instead of inside one of them. Telling each of those accounts which ' +
          'activity it belongs to moves the money into place.',
        details,
      };
    }

    return {
      id,
      name,
      status: 'PASS' as CheckStatus,
      message:
        `All three agree at ${flowCash.toFixed(2)}: the ending cash a Cash Flow Statement over ` +
        "the whole ledger would report, the Balance Sheet's cash accounts, and the sum of every " +
        'money location. Each was derived a different way.',
      details,
    };
  });
}

export async function runLedgerVerification(prisma: QueryClient): Promise<VerificationReport> {
  const start = performance.now();
  const checks: CheckResult[] = await Promise.all([
    checkJournalEntriesBalanced(prisma),
    checkNoOrphanJournalLines(prisma),
    checkNoOrphanReferences(prisma),
    checkReferenceNumbers(prisma),
    checkCashTiesToMoneyLocations(prisma),
    checkOwnerAttributionConsistent(prisma),
    checkNoNegativeCash(prisma),
    checkSystemWideDebitsEqualCredits(prisma),
    checkAccountingEquation(prisma),
    checkSystemRolesOnCoherentTypes(prisma),
    checkNoPostingsIntoLockedPeriods(prisma),
    checkTemporaryAccountsZeroAfterClose(prisma),
    checkRetainedEarningsRollForward(prisma),
    checkReportBasisCorrectlyApplied(prisma),
    checkCashFlowTiesToCash(prisma),
    checkDepreciationWithinCeiling(prisma),
  ]);
  return summarize(checks, performance.now() - start);
}

export type { CheckResult, CheckStatus, VerificationReport };
