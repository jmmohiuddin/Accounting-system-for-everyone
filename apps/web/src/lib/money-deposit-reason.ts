import type { MoneyDepositReason } from '@nfos/shared';

/** Plain-English label for every Money Deposit reason ("Add Money to an
 * Account", founder direction 2026-08-12) — shared between the create
 * dialog's picker and the register's list view so the wording never
 * drifts between the two. */
export const MONEY_DEPOSIT_REASON_LABELS: Record<MoneyDepositReason, string> = {
  OWNER_CAPITAL: 'Owner Money (Capital)',
  CLIENT_PAYMENT: 'Client Payment (not tied to an invoice)',
  OTHER_INCOME: 'Other Income',
  FOUNDER_LOAN: 'Loan (must be paid back)',
};

export function moneyDepositReasonLabel(reason: MoneyDepositReason): string {
  return MONEY_DEPOSIT_REASON_LABELS[reason];
}
