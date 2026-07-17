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
import { TimelineServiceImpl } from '../../../src/services/timeline-service/timeline.service.js';

const dbAvailable = await isLiveDatabaseAvailable();

describe.skipIf(!dbAvailable)('TimelineServiceImpl (live database)', () => {
  it('suppresses a Profit/Loss Allocation sweep from the default feed (TL-08)', async () => {
    await withRollback(async (tx) => {
      const { maruf, mohiuddin } = await getSeededFounders(tx);
      const bank = await createTestMoneyAccount(tx);
      const repos = txRepositories(tx);
      const posting = new JournalPostingServiceImpl(repos.unitOfWork);
      const timeline = new TimelineServiceImpl(new JournalQueryServiceImpl(repos.journal));

      const bankGL = await tx.account.findUniqueOrThrow({ where: { code: '1100' } });
      const revenueAccount = await tx.account.findUniqueOrThrow({ where: { code: '4100' } });
      const plSummary = await tx.account.findUniqueOrThrow({ where: { code: '3900' } });
      const marufProfitShare = await tx.account.findFirstOrThrow({
        where: { founderId: maruf.id, equitySubtype: 'PROFIT_SHARE' },
      });
      const mohiuddinProfitShare = await tx.account.findFirstOrThrow({
        where: { founderId: mohiuddin.id, equitySubtype: 'PROFIT_SHARE' },
      });

      const revenueEntry = await posting.post({
        entryType: 'REVENUE',
        createdByFounderId: maruf.id,
        lines: [
          { accountId: bankGL.id, debit: '80000.00', moneyAccountId: bank.id },
          { accountId: revenueAccount.id, credit: '80000.00' },
        ],
      });
      await checkDeferredConstraintsNow(tx);

      await posting.post({
        entryType: 'PROFIT_ALLOCATION',
        createdByFounderId: maruf.id,
        sourceEntryId: revenueEntry.id,
        lines: [
          { accountId: plSummary.id, debit: '80000.00' },
          { accountId: marufProfitShare.id, credit: '40000.00', founderId: maruf.id },
          { accountId: mohiuddinProfitShare.id, credit: '40000.00', founderId: mohiuddin.id },
        ],
      });
      await checkDeferredConstraintsNow(tx);

      const { items } = await timeline.getFeed();
      expect(items.some((i) => i.id === revenueEntry.id)).toBe(true);
      expect(items.some((i) => i.entryType === 'PROFIT_ALLOCATION')).toBe(false);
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
