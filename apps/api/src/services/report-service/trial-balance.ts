import { Prisma } from '@prisma/client';
import { loadFilteredBalance, type StatementDataDeps } from './statement-data.js';
import {
  TRIAL_BALANCE_LIMITATIONS,
  abnormalExplanationFor,
  isDebitNormal,
  isExpectedContra,
  makeHeader,
  refuseCashBasis,
} from './statement-support.js';
import type { TrialBalanceLine, TrialBalanceOptions, TrialBalanceReport } from './types.js';

/**
 * Trial Balance (FR-60…FR-64, AC-075…AC-079).
 *
 * Rebuilt from the Phase 1A version, which was current-moment only
 * (AUD-28) and reported a balance without saying anything about what a
 * balance does and does not prove. Four things are new and each is a
 * stated requirement:
 *
 *   FR-60  `asOf` any date, with the balanced verdict spelled out.
 *   FR-61  Unadjusted / Adjusted (AC-079) — the same ledger with and
 *          without the entries flagged `isAdjusting`.
 *   FR-62  Abnormal balances flagged WITH an explanation of what an
 *          abnormal balance in that account type usually means.
 *   FR-63  What a trial balance cannot catch, stated plainly (AC-078).
 *
 * Everything is derived from journal lines at read time (A2). There is no
 * stored trial balance and never has been.
 */
export async function buildTrialBalance(
  deps: StatementDataDeps,
  options: TrialBalanceOptions | undefined,
  generatedAt: Date,
): Promise<TrialBalanceReport> {
  if (options?.basis === 'CASH') refuseCashBasis('list of every account and its balance');
  const asOf = options?.asOf;
  const scope = options?.scope ?? 'ADJUSTED';

  // Archived accounts included — see `loadAccountBalances`' own note. A
  // retired account still holding a residual balance has to appear, or the
  // totals stop agreeing with the ledger they came from.
  const accounts = await deps.accounts.findMany({ includeArchived: true });

  // Performance review (2026-07-16), unchanged: fetch every balance
  // concurrently first — `Promise.all` preserves input order regardless of
  // resolution order, so `balances[i]` still lines up with `accounts[i]` —
  // then do the classification pass (synchronous, no I/O) below, keeping
  // line order stable by account code.
  const balances = await Promise.all(
    accounts.map((account) =>
      scope === 'ADJUSTED'
        ? deps.balances.getAccountBalance(account.id, asOf)
        : // FR-61 / AC-079: the unadjusted view is the ledger with the
          // adjusting entries taken back out. Expressed as a filter over
          // the same journal lines, never as a separately maintained
          // "pre-adjustment" figure — there is only ever one ledger.
          loadFilteredBalance(deps, account, asOf, { isAdjusting: false }),
    ),
  );

  const lines: TrialBalanceLine[] = [];
  let totalDebit = new Prisma.Decimal(0);
  let totalCredit = new Prisma.Decimal(0);

  for (const [index, account] of accounts.entries()) {
    // getAccountBalance returns each account's balance in its OWN
    // normal-balance direction (positive when in its expected position,
    // regardless of type). A debit-normal account (ASSET, EXPENSE) sits
    // in the Debit column while positive; a credit-normal account
    // (LIABILITY, EQUITY, REVENUE) sits in the Credit column while
    // positive. Either sitting in the opposite column while negative is
    // an abnormal-but-valid position, still handled correctly here — and
    // now flagged and explained rather than passed over (FR-62).
    const balance = balances[index]!;
    if (balance.isZero()) {
      continue;
    }

    const debitNormal = isDebitNormal(account.type);
    const isDebitSide = debitNormal ? balance.isPositive() : balance.isNegative();

    // A contra account carries the opposite side BY DESIGN (AC-030), so it
    // is not abnormal — flagging Accumulated Depreciation on every single
    // report would teach the reader to ignore the flag, which is the only
    // thing that makes it worth having.
    const isAbnormal = balance.isNegative() && !isExpectedContra(account);
    const amount = balance.abs();

    lines.push({
      accountId: account.id,
      accountCode: account.code,
      accountName: account.name,
      type: account.type,
      debitBalance: isDebitSide ? amount : new Prisma.Decimal(0),
      creditBalance: isDebitSide ? new Prisma.Decimal(0) : amount,
      isAbnormal,
      abnormalExplanation: isAbnormal ? abnormalExplanationFor(account.type) : null,
    });

    if (isDebitSide) {
      totalDebit = totalDebit.plus(amount);
    } else {
      totalCredit = totalCredit.plus(amount);
    }
  }

  const balanced = totalDebit.equals(totalCredit);
  const difference = totalDebit.minus(totalCredit).abs();

  return {
    header: makeHeader({
      statement: 'TRIAL_BALANCE',
      title: scope === 'ADJUSTED' ? 'Adjusted Trial Balance' : 'Unadjusted Trial Balance',
      // A trial balance IS the ledger, listed. It has no basis of its own to
      // apply and `CASH` is refused above; the stamp says what was actually
      // read.
      basis: 'ACCRUAL',
      asOf: asOf ?? generatedAt,
      generatedAt,
    }),
    asOf: asOf ?? generatedAt,
    scope,
    lines,
    totalDebit,
    totalCredit,
    balanced,
    verdict: balanced
      ? `Balanced. Total debits of ${totalDebit.toFixed(2)} equal total credits of ` +
        `${totalCredit.toFixed(2)}.`
      : `NOT balanced. Total debits of ${totalDebit.toFixed(2)} differ from total credits of ` +
        `${totalCredit.toFixed(2)} by ${difference.toFixed(2)}. Every posted entry balances by ` +
        'itself, so a difference here means the ledger has been changed outside the ' +
        'application — run the Verification Report before relying on any statement.',
    limitations: TRIAL_BALANCE_LIMITATIONS,
  };
}
