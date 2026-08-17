import { describe, expect, it } from 'vitest';
import type { NfosEvent } from '../../src/events/catalog.js';
import type { EventPublisher } from '../../src/events/event-bus.js';
import { JournalPostingServiceImpl } from '../../src/services/journal-posting/journal-posting.service.js';
import {
  isLiveDatabaseAvailable,
  withRollback,
  getSeededFounders,
  createTestMoneyAccount,
} from '../helpers/db-test.js';
import { txRepositories } from '../helpers/tx-repositories.js';

/**
 * Services publish domain events — POST-COMMIT ONLY. Uses a capturing
 * fake publisher injected via the constructor (services depend on the
 * narrow EventPublisher interface, which is exactly what makes this test
 * possible without any transport existing).
 *
 * All ledger writes stay inside withRollback — nothing is committed; the
 * "commit" the service observes is its own unit-of-work resolving, which
 * is the correct publication point regardless of the outer test rollback.
 */

class CapturingPublisher implements EventPublisher {
  readonly events: NfosEvent[] = [];
  publish(event: NfosEvent): void {
    this.events.push(event);
  }
  typesSeen(): string[] {
    return this.events.map((e) => e.eventType);
  }
}

const dbAvailable = await isLiveDatabaseAvailable();

describe.skipIf(!dbAvailable)('Service event publishing (live database)', () => {
  it('post() publishes journal.posted + reference-number.assigned + equity.changed after success', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const capturing = new CapturingPublisher();
      const service = new JournalPostingServiceImpl(txRepositories(tx).unitOfWork, capturing);
      const bankGL = await tx.account.findUniqueOrThrow({ where: { code: '1100' } });
      const capital = await tx.account.findFirstOrThrow({
        where: { founderId: maruf.id, equitySubtype: 'CAPITAL' },
      });

      const entry = await service.post({
        entryType: 'CAPITAL_CONTRIBUTION',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: bankGL.id, debit: '5000.00', moneyAccountId: bank.id },
          { accountId: capital.id, credit: '5000.00', founderId: maruf.id },
        ],
      });

      expect(capturing.typesSeen()).toEqual([
        'journal.posted',
        'reference-number.assigned',
        'equity.changed',
      ]);

      const posted = capturing.events[0]! as NfosEvent<'journal.posted'>;
      expect(posted.payload.entryId).toBe(entry.id);
      expect(posted.payload.referenceNumber).toBe(entry.referenceNumber);
      expect(posted.payload.createdByFounderId).toBe(maruf.id);

      const equity = capturing.events[2]! as NfosEvent<'equity.changed'>;
      expect(equity.payload.founderIds).toEqual([maruf.id]);
    });
  });

  it('a non-equity posting publishes NO equity.changed', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const capturing = new CapturingPublisher();
      const service = new JournalPostingServiceImpl(txRepositories(tx).unitOfWork, capturing);
      const bankGL = await tx.account.findUniqueOrThrow({ where: { code: '1100' } });
      const revenue = await tx.account.findUniqueOrThrow({ where: { code: '4100' } });

      await service.post({
        entryType: 'REVENUE',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: bankGL.id, debit: '100.00', moneyAccountId: bank.id },
          { accountId: revenue.id, credit: '100.00' },
        ],
      });

      expect(capturing.typesSeen()).toEqual(['journal.posted', 'reference-number.assigned']);
    });
  });

  it('a REJECTED posting publishes nothing at all (post-commit-only rule)', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const capturing = new CapturingPublisher();
      const service = new JournalPostingServiceImpl(txRepositories(tx).unitOfWork, capturing);
      const bankGL = await tx.account.findUniqueOrThrow({ where: { code: '1100' } });
      const expense = await tx.account.findUniqueOrThrow({ where: { code: '6200' } });

      // Empty money account — BR-19 rejects inside Postgres.
      await expect(
        service.post({
          entryType: 'EXPENSE',
          createdByFounderId: maruf.id,
          lines: [
            { accountId: expense.id, debit: '50.00' },
            { accountId: bankGL.id, credit: '50.00', moneyAccountId: bank.id },
          ],
        }),
      ).rejects.toThrow();

      expect(capturing.events).toHaveLength(0);
    });
  });

  it('reverse() publishes journal.reversed with the linked-allocation id when BR-26 applies', async () => {
    await withRollback(async (tx) => {
      const { maruf, mohiuddin } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const capturing = new CapturingPublisher();
      const service = new JournalPostingServiceImpl(txRepositories(tx).unitOfWork, capturing);
      const bankGL = await tx.account.findUniqueOrThrow({ where: { code: '1100' } });
      const revenue = await tx.account.findUniqueOrThrow({ where: { code: '4100' } });
      const plSummary = await tx.account.findUniqueOrThrow({ where: { code: '3900' } });
      const marufPS = await tx.account.findFirstOrThrow({
        where: { founderId: maruf.id, equitySubtype: 'PROFIT_SHARE' },
      });
      const mohiuddinPS = await tx.account.findFirstOrThrow({
        where: { founderId: mohiuddin.id, equitySubtype: 'PROFIT_SHARE' },
      });

      const revenueEntry = await service.post({
        entryType: 'REVENUE',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: bankGL.id, debit: '800.00', moneyAccountId: bank.id },
          { accountId: revenue.id, credit: '800.00' },
        ],
      });
      const allocation = await service.post({
        entryType: 'FORMAL_EQUITY_ADJUSTMENT',
        createdByFounderId: maruf.id,
        sourceEntryId: revenueEntry.id,
        lines: [
          { accountId: plSummary.id, debit: '800.00' },
          { accountId: marufPS.id, credit: '400.00', founderId: maruf.id },
          { accountId: mohiuddinPS.id, credit: '400.00', founderId: mohiuddin.id },
        ],
      });

      capturing.events.length = 0; // only interested in the reversal's events

      const result = await service.reverse({
        originalEntryId: revenueEntry.id,
        createdByFounderId: maruf.id,
      });

      const reversed = capturing.events.find(
        (e) => e.eventType === 'journal.reversed',
      )! as NfosEvent<'journal.reversed'>;
      expect(reversed.payload.originalEntryId).toBe(revenueEntry.id);
      expect(reversed.payload.reversalEntryId).toBe(result.reversalOfOriginal.id);
      expect(reversed.payload.allocationReversalEntryId).toBe(result.reversalOfAllocation!.id);
      expect(result.reversalOfAllocation!.reversalOfEntryId).toBe(allocation.id);

      // Reversing the sweep touched both founders' Profit Share.
      const equity = capturing.events.find(
        (e) => e.eventType === 'equity.changed',
      )! as NfosEvent<'equity.changed'>;
      expect(new Set(equity.payload.founderIds)).toEqual(new Set([maruf.id, mohiuddin.id]));
    });
  });
});
