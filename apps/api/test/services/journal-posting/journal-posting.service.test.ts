import { describe, it, expect } from 'vitest';
import {
  isLiveDatabaseAvailable,
  withRollback,
  checkDeferredConstraintsNow,
  getSeededFounders,
  createTestMoneyAccount,
} from '../../helpers/db-test.js';
import { txRepositories } from '../../helpers/tx-repositories.js';
import { JournalPostingServiceImpl } from '../../../src/services/journal-posting/journal-posting.service.js';
import { ValidationError } from '../../../src/errors/AppError.js';
import { captureError, expectUserFacingError } from '../../helpers/assert-error-copy.js';

/**
 * Live-database integration coverage for the Journal Posting Service
 * itself — NOT a re-verification of the six triggers (those have their
 * own dedicated suites in test/triggers/, per the Development
 * Specification's Per-Trigger Test Suite Rule). This file only proves the
 * service's own responsibilities: correct entry+line construction,
 * reference-number assignment coming back on the returned object, and the
 * atomic-reversal composition logic (BR-26) actually inserting both
 * reversal rows in one call.
 *
 * Skips cleanly, not hangs or errors, when no live Postgres is reachable —
 * same standing pattern as every other DB-dependent suite in this project.
 */
const dbAvailable = await isLiveDatabaseAvailable();

describe.skipIf(!dbAvailable)('JournalPostingServiceImpl (live database)', () => {
  it('post() rejects an unbalanced entry even when routed through the service (BR-01)', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const service = new JournalPostingServiceImpl(txRepositories(tx).unitOfWork);
      const capitalAccount = await tx.account.findFirstOrThrow({
        where: { founderId: maruf.id, equitySubtype: 'CAPITAL' },
      });

      const error = await captureError(
        service.post({
          entryType: 'CAPITAL_CONTRIBUTION',
          createdByFounderId: maruf.id,
          lines: [{ accountId: capitalAccount.id, credit: '100000.00', founderId: maruf.id }],
        }),
      );

      // Asserted on the SPECIFIC violation, not merely "it threw". BR-01 is
      // the system's headline rule, and a bare toThrow() also passes when
      // the test's own setup is broken — a moved seed account, a bad
      // account id, a broken txRepositories helper. BR-01 could stop being
      // enforced entirely and the test would stay green. Same reasoning as
      // test/triggers/trigger-10-fiscal-period-lock.test.ts:149.
      //
      // `details.rule` rather than the sentence: the sentence is user copy
      // and is expected to be reworded; the rule id is the contract.
      expectUserFacingError(error, {
        code: 'VALIDATION_ERROR',
        rule: 'BR-01',
        // It has to hand the user both totals and the gap, or they cannot
        // find which line is wrong.
        mentions: [/৳\s?100,000/, /apart/],
      });

      // Rejected BEFORE the ledger was touched. The service's own
      // defense-in-depth catches this one line ahead of the deferred
      // trigger, so nothing was written and the deferred check has nothing
      // to complain about — which is the stronger outcome, and worth
      // pinning rather than leaving ambiguous.
      await checkDeferredConstraintsNow(tx);
      expect(await tx.journalEntry.count({ where: { createdByFounderId: maruf.id } })).toBe(0);
    });
  });

  it('post() succeeds end-to-end for a correctly balanced entry and assigns a reference number', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const service = new JournalPostingServiceImpl(txRepositories(tx).unitOfWork);
      const bankGLAccount = await tx.account.findUniqueOrThrow({ where: { code: '1100' } });
      const capitalAccount = await tx.account.findFirstOrThrow({
        where: { founderId: maruf.id, equitySubtype: 'CAPITAL' },
      });

      const entry = await service.post({
        entryType: 'CAPITAL_CONTRIBUTION',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: bankGLAccount.id, debit: '100000.00', moneyAccountId: bank.id },
          { accountId: capitalAccount.id, credit: '100000.00', founderId: maruf.id },
        ],
      });
      await checkDeferredConstraintsNow(tx);

      expect(entry.referenceNumber).toMatch(/^JE-\d{4}-\d{6}$/);
      expect(entry.lines).toHaveLength(2);
    });
  });

  it('reverse() negates the original entry and links reversalOfEntryId', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const service = new JournalPostingServiceImpl(txRepositories(tx).unitOfWork);
      const bankGLAccount = await tx.account.findUniqueOrThrow({ where: { code: '1100' } });
      const capitalAccount = await tx.account.findFirstOrThrow({
        where: { founderId: maruf.id, equitySubtype: 'CAPITAL' },
      });

      const original = await service.post({
        entryType: 'CAPITAL_CONTRIBUTION',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: bankGLAccount.id, debit: '50000.00', moneyAccountId: bank.id },
          { accountId: capitalAccount.id, credit: '50000.00', founderId: maruf.id },
        ],
      });
      await checkDeferredConstraintsNow(tx);

      const { reversalOfOriginal, reversalOfAllocation } = await service.reverse({
        originalEntryId: original.id,
        createdByFounderId: maruf.id,
        reason: 'test reversal',
      });
      await checkDeferredConstraintsNow(tx);

      expect(reversalOfOriginal.reversalOfEntryId).toBe(original.id);
      expect(reversalOfAllocation).toBeUndefined(); // no linked sweep on a capital contribution

      const bankLine = reversalOfOriginal.lines.find((l) => l.accountId === bankGLAccount.id);
      expect(bankLine?.credit.toString()).toBe('50000');
      const capitalLine = reversalOfOriginal.lines.find((l) => l.accountId === capitalAccount.id);
      expect(capitalLine?.debit.toString()).toBe('50000');
    });
  });

  it('reverse() atomically reverses a linked Profit/Loss Allocation sweep in the same call (BR-26)', async () => {
    await withRollback(async (tx) => {
      const { maruf, mohiuddin } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const service = new JournalPostingServiceImpl(txRepositories(tx).unitOfWork);
      const bankGLAccount = await tx.account.findUniqueOrThrow({ where: { code: '1100' } });
      const revenueAccount = await tx.account.findUniqueOrThrow({ where: { code: '4100' } });
      const plSummaryAccount = await tx.account.findUniqueOrThrow({ where: { code: '3900' } });
      const marufProfitShare = await tx.account.findFirstOrThrow({
        where: { founderId: maruf.id, equitySubtype: 'PROFIT_SHARE' },
      });
      const mohiuddinProfitShare = await tx.account.findFirstOrThrow({
        where: { founderId: mohiuddin.id, equitySubtype: 'PROFIT_SHARE' },
      });

      // Deliberately no checkDeferredConstraintsNow() calls until after
      // reverse() below: Trigger 4 is DEFERRABLE INITIALLY DEFERRED, and
      // reverse()'s atomic composition depends on that — it inserts the
      // original's reversal and the linked allocation's reversal as two
      // separate statements in the same transaction, relying on the
      // constraint only being checked once both exist. Forcing it
      // IMMEDIATE any earlier (SET CONSTRAINTS is transaction-scoped, not
      // per-statement) would make the first insert fail before the second
      // one is ever created.
      const revenueEntry = await service.post({
        entryType: 'REVENUE',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: bankGLAccount.id, debit: '80000.00', moneyAccountId: bank.id },
          { accountId: revenueAccount.id, credit: '80000.00' },
        ],
      });

      const allocationEntry = await service.post({
        entryType: 'FORMAL_EQUITY_ADJUSTMENT',
        createdByFounderId: maruf.id,
        sourceEntryId: revenueEntry.id,
        lines: [
          { accountId: plSummaryAccount.id, debit: '80000.00' },
          { accountId: marufProfitShare.id, credit: '40000.00', founderId: maruf.id },
          { accountId: mohiuddinProfitShare.id, credit: '40000.00', founderId: mohiuddin.id },
        ],
      });

      const { reversalOfOriginal, reversalOfAllocation } = await service.reverse({
        originalEntryId: revenueEntry.id,
        createdByFounderId: maruf.id,
        reason: 'test: correcting a mistaken revenue entry',
      });
      await checkDeferredConstraintsNow(tx);

      expect(reversalOfOriginal.reversalOfEntryId).toBe(revenueEntry.id);
      expect(reversalOfAllocation).toBeDefined();
      expect(reversalOfAllocation!.reversalOfEntryId).toBe(allocationEntry.id);
    });
  });

  it('reverse() rejects reversing a REVERSAL entry itself (BR-02)', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const service = new JournalPostingServiceImpl(txRepositories(tx).unitOfWork);
      const bankGLAccount = await tx.account.findUniqueOrThrow({ where: { code: '1100' } });
      const capitalAccount = await tx.account.findFirstOrThrow({
        where: { founderId: maruf.id, equitySubtype: 'CAPITAL' },
      });

      const original = await service.post({
        entryType: 'CAPITAL_CONTRIBUTION',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: bankGLAccount.id, debit: '10000.00', moneyAccountId: bank.id },
          { accountId: capitalAccount.id, credit: '10000.00', founderId: maruf.id },
        ],
      });
      await checkDeferredConstraintsNow(tx);

      const { reversalOfOriginal } = await service.reverse({
        originalEntryId: original.id,
        createdByFounderId: maruf.id,
      });
      await checkDeferredConstraintsNow(tx);

      // The SENTENCE is plain (Document 8 §13.3 V-01 bans "journal" and the
      // rule id from anything a user reads); the rule id survives on the
      // structured `details`, where a log line and a support conversation
      // can still reach it.
      const error = await service
        .reverse({ originalEntryId: reversalOfOriginal.id, createdByFounderId: maruf.id })
        .catch((e: unknown) => e);
      expect(error).toBeInstanceOf(ValidationError);
      expect((error as Error).message).toMatch(/a correction cannot itself be corrected/);
      expect((error as ValidationError).details).toEqual({ rule: 'BR-02' });
    });
  });
});
