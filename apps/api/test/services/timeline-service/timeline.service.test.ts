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
import { JournalQueryServiceImpl } from '../../../src/services/journal-query-service/journal-query.service.js';
import {
  SUPPRESSED_FROM_TIMELINE,
  TimelineServiceImpl,
} from '../../../src/services/timeline-service/timeline.service.js';

const dbAvailable = await isLiveDatabaseAvailable();

describe.skipIf(!dbAvailable)('TimelineServiceImpl (live database)', () => {
  /**
   * TL-08 says an entry that is an automatic CONSEQUENCE of another entry
   * does not get its own Timeline row — it is not something a founder
   * "did." This used to be proved against the 50/50 Profit/Loss Allocation
   * sweep, which was the only thing that qualified.
   *
   * That sweep is retired (PRD §11.6; migration
   * 20260817130000_retire_fifty_fifty_profit_allocation), so the scenario
   * the old test posted can no longer exist — `PROFIT_ALLOCATION` is not a
   * value the enum accepts any more.
   *
   * The test is repointed rather than deleted, because the RULE has not
   * gone anywhere: `SUPPRESSED_FROM_TIMELINE` is deliberately empty, and
   * "empty" is a claim worth pinning. Deleting this would leave the next
   * person to add a suppressed type with no test telling them the
   * mechanism exists, and an untested empty Set is indistinguishable from
   * a Set someone forgot to populate.
   */
  it('suppresses nothing today, because no entry type qualifies (TL-08)', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const repos = txRepositories(tx);
      const posting = new JournalPostingServiceImpl(repos.unitOfWork);
      const timeline = new TimelineServiceImpl(new JournalQueryServiceImpl(repos.journal));

      const bankGL = await tx.account.findUniqueOrThrow({ where: { code: '1100' } });
      const revenueAccount = await tx.account.findUniqueOrThrow({ where: { code: '4100' } });

      const revenueEntry = await posting.post({
        entryType: 'REVENUE',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: bankGL.id, debit: '80000.00', moneyAccountId: bank.id },
          { accountId: revenueAccount.id, credit: '80000.00' },
        ],
      });
      await checkDeferredConstraintsNow(tx);

      const { items } = await timeline.getFeed();
      expect(items.some((i) => i.id === revenueEntry.id)).toBe(true);

      // The substantive claim: with the sweep gone, the feed hides nothing.
      // Asserted against the posted entry rather than against the Set's
      // size, so it fails if someone suppresses a type without meaning to.
      expect(SUPPRESSED_FROM_TIMELINE.size).toBe(0);
      const posted = await tx.journalEntry.findMany({ select: { id: true } });
      for (const entry of posted) {
        expect(items.some((i) => i.id === entry.id)).toBe(true);
      }
    });
  });

  it('a REVERSAL entry appears as its own honest row (TL-06)', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const repos = txRepositories(tx);
      const posting = new JournalPostingServiceImpl(repos.unitOfWork);
      const timeline = new TimelineServiceImpl(new JournalQueryServiceImpl(repos.journal));
      const bankGL = await tx.account.findUniqueOrThrow({ where: { code: '1100' } });
      const capitalAccount = await tx.account.findFirstOrThrow({
        where: { founderId: maruf.id, equitySubtype: 'CAPITAL' },
      });

      const original = await posting.post({
        entryType: 'CAPITAL_CONTRIBUTION',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: bankGL.id, debit: '10000.00', moneyAccountId: bank.id },
          { accountId: capitalAccount.id, credit: '10000.00', founderId: maruf.id },
        ],
      });
      await checkDeferredConstraintsNow(tx);

      const { reversalOfOriginal } = await posting.reverse({
        originalEntryId: original.id,
        createdByFounderId: maruf.id,
      });
      await checkDeferredConstraintsNow(tx);

      const { items } = await timeline.getFeed();
      const reversalItem = items.find((i) => i.id === reversalOfOriginal.id);
      expect(reversalItem?.entryType).toBe('REVERSAL');
      expect(reversalItem?.reversalOfEntryId).toBe(original.id);
    });
  });
});
