import { Prisma } from '@prisma/client';
import { describe, it, expect } from 'vitest';
import {
  isLiveDatabaseAvailable,
  withRollback,
  checkDeferredConstraintsNow,
  getSeededFounders,
  createTestMoneyAccount,
} from '../../helpers/db-test.js';
import { txRepositories } from '../../helpers/tx-repositories.js';
import { generateId } from '../../../src/lib/id.js';
import { eventBus } from '../../../src/events/event-bus.js';
import { NotFoundError, ValidationError } from '../../../src/errors/AppError.js';
import { BalanceEngineImpl } from '../../../src/services/balance-engine/balance-engine.service.js';
import { JournalPostingServiceImpl } from '../../../src/services/journal-posting/journal-posting.service.js';
import { LedgerServiceImpl } from '../../../src/services/report-service/ledger.js';

/**
 * The Ledger (FR-50…FR-53).
 *
 * ── Why this suite builds its own chart ────────────────────────────────
 *
 * Every figure asserted below is HAND-COMPUTED, and that is only possible
 * against accounts whose entire history this test wrote. The seeded chart
 * carries whatever prior rounds' verification sessions left in it, so a
 * ledger of a seeded account has no knowable opening balance and the
 * reconciliation R-06 asks for could only be asserted as "whatever the
 * code said", which proves nothing.
 *
 * Four accounts are created inside the rollback transaction, five entries
 * are posted through the real posting gateway, and the expected opening
 * balance, every running balance, both column totals and the closing
 * balance are written out in full at the top of the reconciliation test.
 *
 * ── Dates ──────────────────────────────────────────────────────────────
 *
 * All inside the seeded fiscal year, so Trigger 10 lets them land, and
 * with one entry deliberately BEFORE the period under test and one AFTER
 * it — a ledger that quietly included either would still balance against
 * itself, and only a boundary case catches it.
 */

const dbAvailable = await isLiveDatabaseAvailable();

/** Inside the seeded fiscal period (Bangladesh July–June), so the postings
 * are accepted; September is the period under test. */
const BEFORE_PERIOD = new Date('2026-08-05T00:00:00.000Z');
const PERIOD_START = new Date('2026-09-01T00:00:00.000Z');
const PERIOD_END = new Date('2026-09-30T23:59:59.999Z');
const AFTER_PERIOD = new Date('2026-10-02T00:00:00.000Z');

const IN_PERIOD_EARLY = new Date('2026-09-05T00:00:00.000Z');
const IN_PERIOD_MID = new Date('2026-09-12T00:00:00.000Z');
const IN_PERIOD_LATE = new Date('2026-09-20T00:00:00.000Z');

function buildLedgerService(repos: ReturnType<typeof txRepositories>): LedgerServiceImpl {
  const balances = new BalanceEngineImpl(
    repos.accounts,
    repos.moneyAccounts,
    repos.founders,
    repos.journalLines,
  );
  // Every collaborator is TRANSACTION-scoped, for the reason
  // tx-repositories.ts states: a globally-scoped repository reads
  // committed rows, and this test's own postings are never committed.
  return new LedgerServiceImpl(repos.accounts, balances, repos.reports, eventBus);
}

/**
 * A chart of four accounts and the five entries below, posted through the
 * real gateway so Trigger 1 balances each one exactly as it would in
 * production.
 *
 *   1. 2026-08-05  BEFORE the period   Dr Cash 10,000 / Cr Payable 10,000
 *   2. 2026-09-05                      Dr Rent  3,000 / Cr Cash    3,000
 *   3. 2026-09-12  COMPOUND            Dr Rent  1,000
 *                                      Dr Tax     150 / Cr Cash    1,150
 *   4. 2026-09-20                      Dr Cash  2,000 / Cr Payable 2,000
 *   5. 2026-10-02  AFTER the period    Dr Rent    500 / Cr Cash      500
 */
async function seedLedgerScenario(tx: Prisma.TransactionClient) {
  const { maruf } = await getSeededFounders(tx);
  const repos = txRepositories(tx);
  const posting = new JournalPostingServiceImpl(repos.unitOfWork);
  const moneyAccount = await createTestMoneyAccount(tx, { name: 'Ledger Test Bank' });

  // Codes are arbitrary strings this test owns — nothing in the ledger
  // resolves an account by code (R-11), so these exist only to satisfy the
  // chart's uniqueness constraint and to give the assertions a stable
  // ordering key in the General Ledger.
  const make = (code: string, name: string, type: 'ASSET' | 'EXPENSE' | 'LIABILITY') =>
    tx.account.create({ data: { id: generateId(), code, name, type } });

  const cash = await make('9911', 'Ledger Test Cash', 'ASSET');
  const rent = await make('9921', 'Ledger Test Rent', 'EXPENSE');
  const payable = await make('9931', 'Ledger Test Payable', 'LIABILITY');
  const tax = await make('9932', 'Ledger Test Tax', 'LIABILITY');

  const post = async (
    entryDate: Date,
    lines: { accountId: string; debit?: string; credit?: string; moneyAccountId?: string }[],
  ) => {
    const entry = await posting.post({
      entryType: 'EXPENSE',
      entryDate,
      createdByFounderId: maruf.id,
      lines,
    });
    await checkDeferredConstraintsNow(tx);
    return entry;
  };

  const opening = await post(BEFORE_PERIOD, [
    { accountId: cash.id, debit: '10000.00', moneyAccountId: moneyAccount.id },
    { accountId: payable.id, credit: '10000.00' },
  ]);
  const simple = await post(IN_PERIOD_EARLY, [
    { accountId: rent.id, debit: '3000.00' },
    { accountId: cash.id, credit: '3000.00', moneyAccountId: moneyAccount.id },
  ]);
  const compound = await post(IN_PERIOD_MID, [
    { accountId: rent.id, debit: '1000.00' },
    { accountId: tax.id, debit: '150.00' },
    { accountId: cash.id, credit: '1150.00', moneyAccountId: moneyAccount.id },
  ]);
  const receipt = await post(IN_PERIOD_LATE, [
    { accountId: cash.id, debit: '2000.00', moneyAccountId: moneyAccount.id },
    { accountId: payable.id, credit: '2000.00' },
  ]);
  const afterPeriod = await post(AFTER_PERIOD, [
    { accountId: rent.id, debit: '500.00' },
    { accountId: cash.id, credit: '500.00', moneyAccountId: moneyAccount.id },
  ]);

  return {
    repos,
    ledger: buildLedgerService(repos),
    accounts: { cash, rent, payable, tax },
    entries: { opening, simple, compound, receipt, afterPeriod },
    period: { startDate: PERIOD_START, endDate: PERIOD_END },
  };
}

describe.skipIf(!dbAvailable)('Ledger (live database)', () => {
  describe('FR-50 — the per-account ledger', () => {
    /**
     * R-06, and the reason this suite exists.
     *
     * Every number below is worked out by hand from the five entries in
     * `seedLedgerScenario`, not read back from the implementation:
     *
     *   opening (10,000 Dr from 5 Aug, before the period)   10,000.00
     *     5 Sep   credit 3,000  →  10,000 − 3,000            7,000.00
     *    12 Sep   credit 1,150  →   7,000 − 1,150            5,850.00
     *    20 Sep   debit  2,000  →   5,850 + 2,000            7,850.00
     *
     *   total debits in the period                            2,000.00
     *   total credits in the period                           4,150.00
     *   net movement (2,000 − 4,150)                         −2,150.00
     *   closing (10,000 − 2,150)                              7,850.00
     *
     * The 2 October entry is outside the period and must not appear; it is
     * a 500 credit, so a ledger that let it in would close at 7,350.00.
     */
    it('reconciles opening + movements to closing, against hand-computed figures', async () => {
      await withRollback(async (tx) => {
        const { ledger, accounts, period } = await seedLedgerScenario(tx);

        const report = await ledger.getAccountLedger({
          accountId: accounts.cash.id,
          ...period,
        });

        expect(report.openingBalance.toFixed(2)).toBe('10000.00');
        expect(report.lines.map((line) => line.runningBalance.toFixed(2))).toEqual([
          '7000.00',
          '5850.00',
          '7850.00',
        ]);
        expect(report.totalDebits.toFixed(2)).toBe('2000.00');
        expect(report.totalCredits.toFixed(2)).toBe('4150.00');
        expect(report.netMovement.toFixed(2)).toBe('-2150.00');
        expect(report.closingBalance.toFixed(2)).toBe('7850.00');

        // The assertion the report makes about itself: the closing balance
        // rolled forward through these lines equals the balance derived
        // independently from the journal at the same date.
        expect(report.reconciliation.independentClosingBalance.toFixed(2)).toBe('7850.00');
        expect(report.reconciliation.difference.toFixed(2)).toBe('0.00');
        expect(report.reconciliation.reconciles).toBe(true);
        expect(report.reconciliation.verdict).toContain('Reconciles');
      });
    });

    it('excludes entries dated outside the period, on both ends', async () => {
      await withRollback(async (tx) => {
        const { ledger, accounts, entries, period } = await seedLedgerScenario(tx);

        const report = await ledger.getAccountLedger({
          accountId: accounts.cash.id,
          ...period,
        });

        const entryIds = report.lines.map((line) => line.entryId);
        expect(entryIds).not.toContain(entries.opening.id);
        expect(entryIds).not.toContain(entries.afterPeriod.id);
        expect(entryIds).toEqual([entries.simple.id, entries.compound.id, entries.receipt.id]);
        // The excluded earlier entry is not lost — it is exactly what the
        // opening balance is.
        expect(report.openingBalance.toFixed(2)).toBe('10000.00');
      });
    });

    it('lists lines in date order, and the running balance follows that order', async () => {
      await withRollback(async (tx) => {
        const { ledger, accounts, period } = await seedLedgerScenario(tx);

        const report = await ledger.getAccountLedger({
          accountId: accounts.cash.id,
          ...period,
        });

        const dates = report.lines.map((line) => line.entryDate.getTime());
        expect(dates).toEqual([...dates].sort((a, b) => a - b));

        let running = report.openingBalance;
        for (const line of report.lines) {
          running = running.plus(line.movement);
          expect(line.runningBalance.equals(running)).toBe(true);
        }
        expect(running.equals(report.closingBalance)).toBe(true);
      });
    });

    it('signs each movement in the account’s own normal-balance direction', async () => {
      await withRollback(async (tx) => {
        const { ledger, accounts, period } = await seedLedgerScenario(tx);

        // Debit-normal: a credit moves the balance DOWN.
        const cash = await ledger.getAccountLedger({ accountId: accounts.cash.id, ...period });
        expect(cash.normalBalance).toBe('DEBIT');
        expect(cash.lines[0]!.movement.toFixed(2)).toBe('-3000.00');

        // Credit-normal: a credit moves the balance UP.
        const payable = await ledger.getAccountLedger({
          accountId: accounts.payable.id,
          ...period,
        });
        expect(payable.normalBalance).toBe('CREDIT');
        expect(payable.lines).toHaveLength(1);
        expect(payable.lines[0]!.movement.toFixed(2)).toBe('2000.00');
        expect(payable.closingBalance.toFixed(2)).toBe('12000.00');
      });
    });

    it('raises NotFoundError for an account that does not exist', async () => {
      await withRollback(async (tx) => {
        const ledger = buildLedgerService(txRepositories(tx));
        await expect(
          ledger.getAccountLedger({
            accountId: '018f4d3a-0000-7000-8000-000000000000',
            startDate: PERIOD_START,
            endDate: PERIOD_END,
          }),
        ).rejects.toBeInstanceOf(NotFoundError);
      });
    });

    it('raises ValidationError when the period runs backwards', async () => {
      await withRollback(async (tx) => {
        const { ledger, accounts } = await seedLedgerScenario(tx);
        await expect(
          ledger.getAccountLedger({
            accountId: accounts.cash.id,
            startDate: PERIOD_END,
            endDate: PERIOD_START,
          }),
        ).rejects.toBeInstanceOf(ValidationError);
      });
    });
  });

  describe('FR-50 — counter-accounts', () => {
    it('names the single counter-account of a two-line entry', async () => {
      await withRollback(async (tx) => {
        const { ledger, accounts, period } = await seedLedgerScenario(tx);

        const report = await ledger.getAccountLedger({
          accountId: accounts.cash.id,
          ...period,
        });
        const line = report.lines[0]!;

        expect(line.counterAccounts).toHaveLength(1);
        expect(line.counterAccounts[0]!.accountId).toBe(accounts.rent.id);
        expect(line.isSplit).toBe(false);
        expect(line.counterAccountSummary).toBe('Ledger Test Rent');
      });
    });

    /**
     * The honesty case. From the bank's side, the compound entry has TWO
     * counter-accounts, and the tempting shortcut — print the first — would
     * tell the reader this payment was rent when 150 of it was tax.
     */
    it('lists every counter-account of a compound entry and says it is a split', async () => {
      await withRollback(async (tx) => {
        const { ledger, accounts, period } = await seedLedgerScenario(tx);

        const report = await ledger.getAccountLedger({
          accountId: accounts.cash.id,
          ...period,
        });
        const line = report.lines[1]!;

        expect(line.isSplit).toBe(true);
        expect(line.counterAccounts.map((counter) => counter.accountId).sort()).toEqual(
          [accounts.rent.id, accounts.tax.id].sort(),
        );
        expect(line.counterAccountSummary).toBe('Split — 2 accounts');
      });
    });

    it('reports the SAME compound entry as a single counter-account from the other side', async () => {
      await withRollback(async (tx) => {
        const { ledger, accounts, entries, period } = await seedLedgerScenario(tx);

        // Rent's line in that entry is a debit, so its counter-accounts are
        // the credit side — one account, not a split. The two rows describe
        // one entry and both descriptions are correct.
        const report = await ledger.getAccountLedger({ accountId: accounts.rent.id, ...period });
        const line = report.lines.find((row) => row.entryId === entries.compound.id)!;

        expect(line.isSplit).toBe(false);
        expect(line.counterAccounts).toHaveLength(1);
        expect(line.counterAccounts[0]!.accountName).toBe('Ledger Test Cash');
      });
    });

    it("carries the entry's origin through, so the drill path can reach the source", async () => {
      await withRollback(async (tx) => {
        const { repos, accounts } = await seedLedgerScenario(tx);
        const { maruf } = await getSeededFounders(tx);
        const posting = new JournalPostingServiceImpl(repos.unitOfWork);
        const sourceId = generateId();
        await posting.post({
          entryType: 'EXPENSE',
          entryDate: IN_PERIOD_LATE,
          createdByFounderId: maruf.id,
          sourceType: 'OFFICE_EXPENSE',
          sourceId,
          lines: [
            { accountId: accounts.rent.id, debit: '25.00' },
            { accountId: accounts.payable.id, credit: '25.00' },
          ],
        });
        await checkDeferredConstraintsNow(tx);

        const ledger = buildLedgerService(repos);
        const report = await ledger.getAccountLedger({
          accountId: accounts.rent.id,
          startDate: PERIOD_START,
          endDate: PERIOD_END,
        });
        const line = report.lines.find((row) => row.sourceId === sourceId)!;

        expect(line.sourceType).toBe('OFFICE_EXPENSE');
        expect(line.referenceNumber).toMatch(/^JE-/);
      });
    });
  });

  describe('FR-51 — the T-account', () => {
    /**
     * Hand-drawn, from the same five entries:
     *
     *        Dr | Ledger Test Cash |          Cr
     *   Balance b/d      10,000.00 | 5 Sep      3,000.00
     *   20 Sep            2,000.00 | 12 Sep     1,150.00
     *                              | Balance c/d 7,850.00
     *                   ──────────  ──────────
     *                    12,000.00    12,000.00
     */
    it('puts the opening balance and each posting on the right side, and rules off equal', async () => {
      await withRollback(async (tx) => {
        const { ledger, accounts, period } = await seedLedgerScenario(tx);

        const { tAccount } = await ledger.getAccountLedger({
          accountId: accounts.cash.id,
          ...period,
        });

        expect(tAccount.debits.map((row) => [row.label, row.amount.toFixed(2)])).toEqual([
          ['Balance b/d', '10000.00'],
          ['Ledger Test Payable', '2000.00'],
        ]);
        expect(tAccount.credits.map((row) => [row.label, row.amount.toFixed(2)])).toEqual([
          ['Ledger Test Rent', '3000.00'],
          ['Split — 2 accounts', '1150.00'],
          ['Balance c/d', '7850.00'],
        ]);

        expect(tAccount.debitTotal.toFixed(2)).toBe('12000.00');
        expect(tAccount.creditTotal.toFixed(2)).toBe('12000.00');
        expect(tAccount.debitTotal.equals(tAccount.creditTotal)).toBe(true);
      });
    });

    it('carries the balance down on the short side and names the side it closes on', async () => {
      await withRollback(async (tx) => {
        const { ledger, accounts, period } = await seedLedgerScenario(tx);

        const { tAccount } = await ledger.getAccountLedger({
          accountId: accounts.cash.id,
          ...period,
        });

        expect(tAccount.balancingSide).toBe('CREDIT');
        expect(tAccount.balancingAmount.toFixed(2)).toBe('7850.00');
        expect(tAccount.closingSide).toBe('DEBIT');
        expect(tAccount.closingAmount.toFixed(2)).toBe('7850.00');
        expect(tAccount.verdict).toContain('debit balance');
        expect(tAccount.verdict).toContain('normal side');
        expect(tAccount.verdict).not.toContain('OPPOSITE');
      });
    });

    /**
     * An asset sitting in credit is abnormal and valid — an overdrawn bank
     * account is the everyday example — and the T-account has to draw it
     * that way rather than flip it to look tidy.
     */
    it('draws an abnormal balance on the opposite side and says so', async () => {
      await withRollback(async (tx) => {
        const { repos, accounts } = await seedLedgerScenario(tx);
        const { maruf } = await getSeededFounders(tx);
        const posting = new JournalPostingServiceImpl(repos.unitOfWork);
        // Cash stands at 7,850 Dr at the period end; take out 9,000 more.
        await posting.post({
          entryType: 'EXPENSE',
          entryDate: IN_PERIOD_LATE,
          createdByFounderId: maruf.id,
          lines: [
            { accountId: accounts.rent.id, debit: '9000.00' },
            { accountId: accounts.cash.id, credit: '9000.00' },
          ],
        });
        await checkDeferredConstraintsNow(tx);

        const ledger = buildLedgerService(repos);
        const report = await ledger.getAccountLedger({
          accountId: accounts.cash.id,
          startDate: PERIOD_START,
          endDate: PERIOD_END,
        });

        expect(report.closingBalance.toFixed(2)).toBe('-1150.00');
        expect(report.tAccount.closingSide).toBe('CREDIT');
        expect(report.tAccount.balancingSide).toBe('DEBIT');
        expect(report.tAccount.verdict).toContain('OPPOSITE of the normal');
        expect(report.reconciliation.reconciles).toBe(true);
      });
    });

    it('brings an abnormal OPENING balance down on the opposite side too', async () => {
      await withRollback(async (tx) => {
        const { repos, accounts } = await seedLedgerScenario(tx);
        const { maruf } = await getSeededFounders(tx);
        const posting = new JournalPostingServiceImpl(repos.unitOfWork);
        // Before the period, push cash from 10,000 Dr to 2,000 Cr.
        await posting.post({
          entryType: 'EXPENSE',
          entryDate: BEFORE_PERIOD,
          createdByFounderId: maruf.id,
          lines: [
            { accountId: accounts.rent.id, debit: '12000.00' },
            { accountId: accounts.cash.id, credit: '12000.00' },
          ],
        });
        await checkDeferredConstraintsNow(tx);

        const ledger = buildLedgerService(repos);
        const { tAccount, openingBalance } = await ledger.getAccountLedger({
          accountId: accounts.cash.id,
          startDate: PERIOD_START,
          endDate: PERIOD_END,
        });

        expect(openingBalance.toFixed(2)).toBe('-2000.00');
        expect(tAccount.debits.some((row) => row.label === 'Balance b/d')).toBe(false);
        expect(tAccount.credits.find((row) => row.label === 'Balance b/d')?.amount.toFixed(2)).toBe(
          '2000.00',
        );
      });
    });

    it('has no carried-down figure when the two sides already agree', async () => {
      await withRollback(async (tx) => {
        const { repos, accounts } = await seedLedgerScenario(tx);
        const { maruf } = await getSeededFounders(tx);
        const posting = new JournalPostingServiceImpl(repos.unitOfWork);
        // Tax was debited 150 by the compound entry; credit it back inside
        // the same period, so the two sides of its T-account are equal.
        await posting.post({
          entryType: 'EXPENSE',
          entryDate: IN_PERIOD_LATE,
          createdByFounderId: maruf.id,
          lines: [
            { accountId: accounts.rent.id, debit: '150.00' },
            { accountId: accounts.tax.id, credit: '150.00' },
          ],
        });
        await checkDeferredConstraintsNow(tx);

        const ledger = buildLedgerService(repos);
        const { tAccount, closingBalance } = await ledger.getAccountLedger({
          accountId: accounts.tax.id,
          startDate: PERIOD_START,
          endDate: PERIOD_END,
        });

        expect(closingBalance.toFixed(2)).toBe('0.00');
        expect(tAccount.balancingSide).toBeNull();
        expect(tAccount.closingSide).toBeNull();
        expect(tAccount.debits.some((row) => row.label === 'Balance c/d')).toBe(false);
        expect(tAccount.credits.some((row) => row.label === 'Balance c/d')).toBe(false);
        expect(tAccount.verdict).toContain('closes at zero');
      });
    });
  });

  describe('FR-52 — the General Ledger', () => {
    it('groups the period by account, with each account carrying its own balances', async () => {
      await withRollback(async (tx) => {
        const { ledger, accounts, period } = await seedLedgerScenario(tx);

        const report = await ledger.getGeneralLedger({
          ...period,
          accountIds: [accounts.cash.id, accounts.rent.id, accounts.payable.id, accounts.tax.id],
        });

        const cash = report.accounts.find((row) => row.accountId === accounts.cash.id)!;
        expect(cash.openingBalance.toFixed(2)).toBe('10000.00');
        expect(cash.closingBalance.toFixed(2)).toBe('7850.00');
        expect(cash.lines).toHaveLength(3);
        expect(cash.reconciles).toBe(true);

        const rent = report.accounts.find((row) => row.accountId === accounts.rent.id)!;
        expect(rent.openingBalance.toFixed(2)).toBe('0.00');
        expect(rent.closingBalance.toFixed(2)).toBe('4000.00');
        expect(rent.lines).toHaveLength(2);

        expect(report.accountsWithActivity).toBe(4);
        expect(report.allAccountsReconcile).toBe(true);
        // Ordered by account code, so the report reads the way a chart does.
        expect(report.accounts.map((row) => row.accountCode)).toEqual([
          '9911',
          '9921',
          '9931',
          '9932',
        ]);
      });
    });

    it('produces the same per-account figures as the per-account ledger', async () => {
      await withRollback(async (tx) => {
        const { ledger, accounts, period } = await seedLedgerScenario(tx);

        const [single, general] = await Promise.all([
          ledger.getAccountLedger({ accountId: accounts.cash.id, ...period }),
          ledger.getGeneralLedger({ ...period, accountIds: [accounts.cash.id] }),
        ]);
        const fromGeneral = general.accounts[0]!;

        expect(fromGeneral.openingBalance.equals(single.openingBalance)).toBe(true);
        expect(fromGeneral.closingBalance.equals(single.closingBalance)).toBe(true);
        expect(fromGeneral.lines.map((line) => line.runningBalance.toFixed(2))).toEqual(
          single.lines.map((line) => line.runningBalance.toFixed(2)),
        );
      });
    });

    /**
     * The whole-chart cross-foot. Every entry balances by itself (BR-01),
     * so any set of whole entries does — which makes a difference here a
     * signal that a line was dropped between the journal and this report,
     * and nothing else.
     */
    it('cross-foots over the whole chart', async () => {
      await withRollback(async (tx) => {
        const { ledger, period } = await seedLedgerScenario(tx);

        const report = await ledger.getGeneralLedger(period);

        expect(report.totalDebits.equals(report.totalCredits)).toBe(true);
        expect(report.crossFootDifference.toFixed(2)).toBe('0.00');
        expect(report.crossFootAgrees).toBe(true);
        expect(report.crossFootVerdict).toContain('Cross-foots');
        expect(report.allAccountsReconcile).toBe(true);
      });
    });

    it('says outright that a FILTERED general ledger is not expected to cross-foot', async () => {
      await withRollback(async (tx) => {
        const { ledger, accounts, period } = await seedLedgerScenario(tx);

        // Only one side of every entry is in view here, so the totals
        // genuinely differ — and reporting that as "not balanced" would
        // cry wolf on every filtered read.
        const report = await ledger.getGeneralLedger({
          ...period,
          accountIds: [accounts.cash.id],
        });

        expect(report.crossFootVerdict).toContain('Filtered');
        expect(report.crossFootVerdict).not.toContain('DOES NOT');
      });
    });

    it('leaves out accounts with no opening balance and no activity, unless asked', async () => {
      await withRollback(async (tx) => {
        const { ledger, period } = await seedLedgerScenario(tx);

        const trimmed = await ledger.getGeneralLedger(period);
        const everything = await ledger.getGeneralLedger({ ...period, includeEmptyAccounts: true });

        expect(everything.accounts.length).toBeGreaterThan(trimmed.accounts.length);
        for (const account of trimmed.accounts) {
          expect(account.lines.length > 0 || !account.openingBalance.isZero()).toBe(true);
        }
        // Dropping the empty accounts changes nothing about the figures.
        expect(everything.totalDebits.equals(trimmed.totalDebits)).toBe(true);
        expect(everything.totalCredits.equals(trimmed.totalCredits)).toBe(true);
      });
    });

    it('narrows to one account type when asked', async () => {
      await withRollback(async (tx) => {
        const { ledger, accounts, period } = await seedLedgerScenario(tx);

        const report = await ledger.getGeneralLedger({ ...period, type: 'EXPENSE' });

        expect(report.accounts.every((row) => row.accountType === 'EXPENSE')).toBe(true);
        expect(report.accounts.some((row) => row.accountId === accounts.rent.id)).toBe(true);
        expect(report.accounts.some((row) => row.accountId === accounts.cash.id)).toBe(false);
      });
    });

    it('answers honestly when the selection matches no account at all', async () => {
      await withRollback(async (tx) => {
        const { ledger, period } = await seedLedgerScenario(tx);

        const report = await ledger.getGeneralLedger({
          ...period,
          accountIds: ['018f4d3a-0000-7000-8000-000000000000'],
        });

        expect(report.accounts).toEqual([]);
        expect(report.crossFootVerdict).toContain('No accounts match');
        expect(new Prisma.Decimal(report.totalDebits).isZero()).toBe(true);
      });
    });

    it('raises ValidationError when the period runs backwards', async () => {
      await withRollback(async (tx) => {
        const ledger = buildLedgerService(txRepositories(tx));
        await expect(
          ledger.getGeneralLedger({ startDate: PERIOD_END, endDate: PERIOD_START }),
        ).rejects.toBeInstanceOf(ValidationError);
      });
    });
  });
});
