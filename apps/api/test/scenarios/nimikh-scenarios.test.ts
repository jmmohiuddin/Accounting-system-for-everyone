import { describe, expect, it } from 'vitest';
import {
  computeAccountBalance,
  computeFounderEquity,
  computeMoneyAccountBalance,
} from '../../src/verification/balance-utils.js';
import { runLedgerVerification } from '../../src/verification/ledger-verification.js';
import {
  checkDeferredConstraintsNow,
  getSeededAccount,
  isLiveDatabaseAvailable,
  withRollback,
} from '../helpers/db-test.js';
import {
  allocateProfit,
  buildScenarioContext,
  founderInvests,
  payExpense,
  receiveClientAdvance,
  receiveClientFinalPayment,
  returnCapital,
  reverseEntry,
  withdrawProfit,
} from './scenario-helpers.js';

/**
 * Scenario Test Library — ten named, realistic Nimikh situations posted as
 * one continuous narrative (so later scenarios build on the accumulated
 * state earlier ones left behind, the way the real company's ledger
 * would), each immediately asserted against its expected resulting
 * balance. Ends with a full Ledger Verification Engine run to confirm the
 * whole sequence is, and remains, provably correct.
 */

const dbAvailable = await isLiveDatabaseAvailable();

describe.skipIf(!dbAvailable)('Scenario Test Library — realistic Nimikh narrative', () => {
  it('runs all ten scenarios in sequence, each verified against its expected balance', async () => {
    await withRollback(async (tx) => {
      const ctx = await buildScenarioContext(tx);
      const tooling = await getSeededAccount(tx, '6200');
      const deferredRevenue = await getSeededAccount(tx, '2200');
      const revenue = await getSeededAccount(tx, '4100');

      // 1. Maruf invests ৳100,000 as founder capital.
      await founderInvests(ctx, ctx.maruf.id, '100000.00');
      await checkDeferredConstraintsNow(tx);
      expect((await computeMoneyAccountBalance(tx, ctx.moneyAccountId)).value.toFixed(2)).toBe(
        '100000.00',
      );
      expect((await computeFounderEquity(tx, ctx.maruf.id)).capital.value.toFixed(2)).toBe(
        '100000.00',
      );

      // 2. Mohiuddin invests ৳100,000 as founder capital.
      await founderInvests(ctx, ctx.mohiuddin.id, '100000.00');
      await checkDeferredConstraintsNow(tx);
      expect((await computeMoneyAccountBalance(tx, ctx.moneyAccountId)).value.toFixed(2)).toBe(
        '200000.00',
      );
      expect((await computeFounderEquity(tx, ctx.mohiuddin.id)).capital.value.toFixed(2)).toBe(
        '100000.00',
      );

      // 3. Domain purchase — ৳1,500 (later discovered to be a mistake; reversed in scenario 10).
      const domainPurchase = await payExpense(
        ctx,
        ctx.maruf.id,
        '6200',
        '1500.00',
        'Domain registration',
      );
      await checkDeferredConstraintsNow(tx);
      expect((await computeMoneyAccountBalance(tx, ctx.moneyAccountId)).value.toFixed(2)).toBe(
        '198500.00',
      );
      expect((await computeAccountBalance(tx, tooling.id)).value.toFixed(2)).toBe('1500.00');

      // 4. Hosting renewal — ৳3,500.
      await payExpense(ctx, ctx.mohiuddin.id, '6200', '3500.00', 'Annual hosting renewal');
      await checkDeferredConstraintsNow(tx);
      expect((await computeMoneyAccountBalance(tx, ctx.moneyAccountId)).value.toFixed(2)).toBe(
        '195000.00',
      );
      expect((await computeAccountBalance(tx, tooling.id)).value.toFixed(2)).toBe('5000.00');

      // 5. Client advance — ৳50,000 received before work begins (Deferred Revenue).
      await receiveClientAdvance(ctx, ctx.maruf.id, '50000.00');
      await checkDeferredConstraintsNow(tx);
      expect((await computeMoneyAccountBalance(tx, ctx.moneyAccountId)).value.toFixed(2)).toBe(
        '245000.00',
      );
      expect((await computeAccountBalance(tx, deferredRevenue.id)).value.toFixed(2)).toBe(
        '50000.00',
      );

      // 6. Client final payment — ৳70,000 on project completion (earned Revenue).
      await receiveClientFinalPayment(ctx, ctx.maruf.id, '70000.00');
      await checkDeferredConstraintsNow(tx);
      expect((await computeMoneyAccountBalance(tx, ctx.moneyAccountId)).value.toFixed(2)).toBe(
        '315000.00',
      );
      expect((await computeAccountBalance(tx, revenue.id)).value.toFixed(2)).toBe('70000.00');

      // 7. Profit allocation — ৳60,000 net profit split 50/50.
      const allocation = await allocateProfit(ctx, '60000.00');
      await checkDeferredConstraintsNow(tx);
      expect(allocation.marufShare).toBe('30000.00');
      expect(allocation.mohiuddinShare).toBe('30000.00');
      expect((await computeFounderEquity(tx, ctx.maruf.id)).profitShare.value.toFixed(2)).toBe(
        '30000.00',
      );
      expect((await computeFounderEquity(tx, ctx.mohiuddin.id)).profitShare.value.toFixed(2)).toBe(
        '30000.00',
      );
      // Non-cash sweep — money balance is unaffected.
      expect((await computeMoneyAccountBalance(tx, ctx.moneyAccountId)).value.toFixed(2)).toBe(
        '315000.00',
      );

      // 8. Profit withdrawal — Maruf takes ৳10,000 of his allocated profit as cash.
      await withdrawProfit(ctx, ctx.maruf.id, '10000.00');
      await checkDeferredConstraintsNow(tx);
      expect((await computeMoneyAccountBalance(tx, ctx.moneyAccountId)).value.toFixed(2)).toBe(
        '305000.00',
      );
      expect((await computeFounderEquity(tx, ctx.maruf.id)).profitShare.value.toFixed(2)).toBe(
        '20000.00',
      );

      // 9. Capital return — Mohiuddin withdraws ৳20,000 of his original capital.
      await returnCapital(ctx, ctx.mohiuddin.id, '20000.00');
      await checkDeferredConstraintsNow(tx);
      expect((await computeMoneyAccountBalance(tx, ctx.moneyAccountId)).value.toFixed(2)).toBe(
        '285000.00',
      );
      expect((await computeFounderEquity(tx, ctx.mohiuddin.id)).capital.value.toFixed(2)).toBe(
        '80000.00',
      );

      // 10. Reversal of the mistaken domain purchase from scenario 3.
      await reverseEntry(
        ctx,
        ctx.maruf.id,
        domainPurchase,
        'Domain purchase posted to the wrong period — reversed',
      );
      await checkDeferredConstraintsNow(tx);
      expect((await computeMoneyAccountBalance(tx, ctx.moneyAccountId)).value.toFixed(2)).toBe(
        '286500.00',
      );
      expect((await computeAccountBalance(tx, tooling.id)).value.toFixed(2)).toBe('3500.00');

      // Final position: total combined founder equity after all ten scenarios.
      const marufEquity = await computeFounderEquity(tx, ctx.maruf.id);
      const mohiuddinEquity = await computeFounderEquity(tx, ctx.mohiuddin.id);
      expect(marufEquity.totalEquity.toFixed(2)).toBe('120000.00'); // 100,000 capital + 20,000 profit share
      expect(mohiuddinEquity.totalEquity.toFixed(2)).toBe('110000.00'); // 80,000 capital + 30,000 profit share

      // The whole narrative, end to end, is provably correct.
      const report = await runLedgerVerification(tx);
      // Named, not merely counted. A bare PASS assertion says the narrative
      // broke something and nothing about what — which, on a fixture that
      // builds ten scenarios in sequence, is most of the debugging cost.
      const notPassing = report.checks
        .filter((c) => c.status !== 'PASS')
        .map((c) => `[${c.status}] ${c.id}: ${c.message}`);
      expect(notPassing).toEqual([]);
      expect(report.summary.overallStatus).toBe('PASS');
      expect(report.summary.fail).toBe(0);
    });
  });
});
