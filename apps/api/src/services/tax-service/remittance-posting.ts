import { Prisma } from '@prisma/client';
import type { JournalLineInput } from '../journal-posting/types.js';

/**
 * THE VAT REMITTANCE POSTING RULE — settling a period's net position with
 * the tax authority.
 *
 * Pure, in the same sense and for the same reason as
 * `client-due-service/accrual-posting.ts`: it proposes journal lines and
 * does nothing else. No database, no id generation, no account lookup —
 * accounts arrive already resolved BY ROLE (R-11/TR-COA-01), and no account
 * code is spelled anywhere in this file. `JournalPostingService` remains
 * the only thing that writes an entry (A1).
 *
 * Separately exported so R-06 is met the only way it should be: a test
 * asserting the exact debit and credit of every line against a
 * hand-computed expectation, with no database in the way.
 *
 * ── Why this exists at all ─────────────────────────────────────────────
 *
 * Nothing in this codebase has ever DEBITED the tax payable account. Every
 * invoice credits it and nothing takes it back out, so the liability only
 * ever grows — a `TaxReturnPeriod` that could reach `FILED` but never
 * `PAID` would be a dead end, and the Balance Sheet would carry a VAT
 * liability that is never discharged no matter what the business actually
 * paid. This is the missing half.
 *
 * ── Why the DIRECTION is derived rather than chosen by a flag ──────────
 *
 * A period's net position is output VAT less input VAT, and it can fall
 * either way: normally the business owes the authority, but a period with
 * more input than output VAT leaves the authority owing the business.
 *
 * Rather than a `kind: 'PAYMENT' | 'REFUND'` input that a caller could set
 * inconsistently with the amount, the direction is derived from the SIGN of
 * the net position — the same technique TR-DEP-03 uses for a disposal's
 * gain or loss, where the direction is "whatever makes the entry balance".
 * That is both correct and impossible to contradict: there is one input, so
 * there is nothing for it to disagree with.
 *
 *   net position POSITIVE — the business owes, and pays:
 *       debit  Tax Payable      (the liability is discharged)
 *       credit the money location (cash leaves)
 *
 *   net position NEGATIVE — the authority owes, and refunds:
 *       debit  the money location (cash arrives)
 *       credit Tax Payable        (reversing the debit balance that a
 *                                  refund-due period left on the account)
 *
 * Both are the same two accounts with the sides swapped, which is what
 * makes the pair a single rule rather than two.
 *
 * ── On the refund case being written before input VAT exists ───────────
 *
 * A refund cannot arise today: nothing computes input VAT, so a period's
 * net position is output VAT and can only be positive or zero. The branch
 * is written anyway because the DIRECTION is pure double-entry — it depends
 * on the sign of a number, not on any fact the schema will supply — and
 * writing it now means the day input VAT lands, this file needs no change
 * and its behaviour was decided while the reasoning was in view rather than
 * under pressure. It is fully tested against hand-computed figures for the
 * same reason.
 */

/** The two accounts a remittance touches, resolved by role by the caller. */
export interface RemittancePostingAccounts {
  /** TAX_PAYABLE. The liability being discharged (or, on a refund, the
   * debit balance being cleared). */
  taxPayableAccountId: string;
  /** The GL account behind the money location the payment moves through —
   * BANK, CASH or MOBILE_WALLET, resolved by `resolveMoneyLocation`. */
  moneyGLAccountId: string;
  /** The Money Location itself, stamped on the money line (Architecture
   * §2.2) so the payment shows up against the account it actually moved
   * through. */
  moneyAccountId: string;
}

/**
 * `netPosition` is output VAT less input VAT for the period: POSITIVE when
 * the business owes the authority, NEGATIVE when the authority owes the
 * business. Zero is rejected — see below.
 */
export function buildVatRemittanceLines(
  netPosition: Prisma.Decimal,
  accounts: RemittancePostingAccounts,
): JournalLineInput[] {
  // A nil return is a real and ordinary thing to FILE, and posting nothing
  // for it is correct — an entry with two zero lines is rejected by V-02
  // anyway, and would say that money moved when none did. So this refuses
  // rather than returning an unpostable pair, and the caller marks the
  // period filed without an entry. The refusal is loud because a silent
  // empty array would look like a posting that succeeded.
  if (netPosition.isZero()) {
    throw new Error(
      'A nil VAT return posts no entry. File the period without one rather than posting two zero lines.',
    );
  }

  if (netPosition.greaterThan(0)) {
    return [
      { accountId: accounts.taxPayableAccountId, debit: netPosition },
      {
        accountId: accounts.moneyGLAccountId,
        credit: netPosition,
        moneyAccountId: accounts.moneyAccountId,
      },
    ];
  }

  // Negative: the authority refunds. `abs()` because a journal line's
  // amount is always the unsigned magnitude and the SIDE carries the
  // direction — a negative debit would balance arithmetically and is
  // rejected by V-02, correctly.
  const refund = netPosition.abs();
  return [
    {
      accountId: accounts.moneyGLAccountId,
      debit: refund,
      moneyAccountId: accounts.moneyAccountId,
    },
    { accountId: accounts.taxPayableAccountId, credit: refund },
  ];
}
