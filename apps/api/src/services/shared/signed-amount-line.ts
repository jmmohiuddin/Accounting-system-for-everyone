import { Prisma } from '@prisma/client';
import type { JournalLineInput } from '../journal-posting/types.js';

/**
 * Converts a signed amount (positive or negative) into a correctly-directed
 * debit/credit journal line, given the target account's normal balance
 * side. Shared by any service that needs to post an amount whose sign can
 * flip (e.g. the Equity Engine's Profit/Loss Allocation sweep, where a
 * loss makes every line's direction invert relative to a profit) — single
 * place for this arithmetic so it's never reimplemented per call site.
 */
export function debitNormalLine(
  accountId: string,
  signedAmount: Prisma.Decimal,
  extra?: { moneyAccountId?: string; founderId?: string },
): JournalLineInput {
  if (signedAmount.isNegative()) {
    return { accountId, credit: signedAmount.abs(), ...extra };
  }
  return { accountId, debit: signedAmount, ...extra };
}

export function creditNormalLine(
  accountId: string,
  signedAmount: Prisma.Decimal,
  extra?: { moneyAccountId?: string; founderId?: string },
): JournalLineInput {
  if (signedAmount.isNegative()) {
    return { accountId, debit: signedAmount.abs(), ...extra };
  }
  return { accountId, credit: signedAmount, ...extra };
}
