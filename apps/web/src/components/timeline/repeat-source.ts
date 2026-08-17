import type {
  JournalEntryType,
  MoneyDepositDto,
  OfficeExpenseDto,
  TimelineEntryDto,
} from '@nfos/shared';

/**
 * "Repeat a recent action" (FR-35) — deciding what, if anything, an entry
 * on the Timeline can be repeated as.
 *
 * ══════════════════════════════════════════════════════════════════════
 *  Why repeating is a lookup and not a copy
 * ══════════════════════════════════════════════════════════════════════
 *
 * A `TimelineEntryDto` carries a description, an amount and a type. That
 * is enough to *show* an event and nowhere near enough to *recreate* one:
 * it does not say which money location the money came out of, what the
 * founder called the category, or who was responsible. A repeat built from
 * the Timeline row alone would therefore have to guess those, and a guessed
 * money location is a real entry against the wrong bank account.
 *
 * So a repeat is resolved back to the register row the entry came from —
 * the Office Expense or the Money Deposit whose `journalEntryId` is this
 * entry — and the form is filled from THAT. If no register row owns the
 * entry, there is nothing to repeat and the product says so rather than
 * offering a form it would have to invent half of.
 *
 * ══════════════════════════════════════════════════════════════════════
 *  Why it never records anything by itself
 * ══════════════════════════════════════════════════════════════════════
 *
 * A recorded entry is permanent (AC-063) and the only way to undo one is a
 * dated correction that both entries carry forever (AC-064). A one-tap
 * repeat that recorded on the tap would make a mis-tap into a permanent
 * fact in the founder's history plus a permanent correction beside it.
 * Every path here therefore ends at a filled-in form with its own submit
 * button, and `resolveRepeatSource` returns *values*, never an action.
 */

/**
 * Types a repeat can even be attempted for.
 *
 * These are exactly the types the two simple registers produce. Everything
 * else is excluded deliberately, and each exclusion has a reason:
 *
 * - `REVERSAL` — repeating a correction would correct an entry a second
 *   time. The founder means to redo the *original*, never the fix.
 * - `OPENING_BALANCE` — a business has one opening position, by
 *   definition. A second one is never what anybody meant.
 * - `TRANSFER`, `ASSET_CONVERSION`, `ASSET_DISPOSAL`,
 *   `FORMAL_EQUITY_ADJUSTMENT`, `CAPITAL_RETURN`, `PROFIT_WITHDRAWAL`,
 *   `FOUNDER_LOAN_REPAYMENT` — real actions, but each is recorded through
 *   a screen with its own rules and its own second party. Offering to
 *   repeat one from here would open a form this module cannot fill.
 *
 * The list is an allowlist rather than a denylist on purpose: a new entry
 * type added later gets no repeat button until somebody decides it should,
 * which is the safe direction for a feature that writes to the ledger.
 */
const REPEATABLE_TYPES: readonly JournalEntryType[] = [
  'EXPENSE',
  'REVENUE',
  'CAPITAL_CONTRIBUTION',
  'FOUNDER_LOAN',
];

/**
 * A cheap, honest predicate for whether to OFFER the repeat control.
 *
 * It reads only the Timeline row, so it costs nothing and can run for
 * every row on screen. It is deliberately allowed to be optimistic: it
 * says "this kind of thing is repeatable", and only the dialog can say
 * whether this particular one still has a register row behind it. Being
 * wrong here costs the founder one dialog that explains itself; being
 * pessimistic here would hide the feature on entries that do work.
 */
export function canOfferRepeat(entry: TimelineEntryDto): boolean {
  if (entry.reversalOfEntryId !== null) return false;
  return REPEATABLE_TYPES.includes(entry.entryType);
}

/** The Office Expense form's fields, pre-filled. */
export interface OfficeExpenseRepeatValues {
  category: string;
  description: string;
  amount: string;
  moneyAccountId: string;
  responsiblePerson: string;
  note: string;
}

/** The Add Money form's fields, pre-filled. */
export interface MoneyDepositRepeatValues {
  amount: string;
  moneyAccountId: string;
  reason: MoneyDepositDto['reason'];
  relatedFounderId: string;
  note: string;
}

export type RepeatSource =
  | { kind: 'office-expense'; values: OfficeExpenseRepeatValues }
  | { kind: 'money-deposit'; values: MoneyDepositRepeatValues }
  | null;

/**
 * Finds the register row behind a Timeline entry and turns it into form
 * values.
 *
 * ── What is deliberately NOT carried over ──────────────────────────────
 *
 * **The date.** A repeat is today's action, not last month's re-run, and
 * both create endpoints default an omitted date to today. Copying the
 * original's date would quietly record an expense into a month the founder
 * may already have closed.
 *
 * **Any attached proof.** The receipt for June's internet bill is not the
 * receipt for July's. Carrying it across would attach a document that
 * genuinely does not evidence the new entry.
 *
 * ── What IS carried over, including the amount ─────────────────────────
 *
 * Everything else, the amount included. Rent and internet are the same
 * figure month after month, which is the entire reason this feature is
 * worth having; and the form the founder confirms shows the amount in an
 * editable field, so a repeat that costs more this month is one edit away
 * rather than a full re-entry.
 *
 * An archived register row still resolves. Archiving retires a row from
 * the register's list; it does not mean the founder never spent that money
 * or will not spend it again next month.
 */
export function resolveRepeatSource(
  entry: TimelineEntryDto,
  expenses: readonly OfficeExpenseDto[] | undefined,
  deposits: readonly MoneyDepositDto[] | undefined,
): RepeatSource {
  const expense = expenses?.find((row) => row.journalEntryId === entry.id);
  if (expense) {
    return {
      kind: 'office-expense',
      values: {
        category: expense.category,
        description: expense.description ?? '',
        amount: expense.amount,
        moneyAccountId: expense.moneyAccountId,
        responsiblePerson: expense.responsiblePerson,
        note: expense.note ?? '',
      },
    };
  }

  const deposit = deposits?.find((row) => row.journalEntryId === entry.id);
  if (deposit) {
    return {
      kind: 'money-deposit',
      values: {
        amount: deposit.amount,
        moneyAccountId: deposit.moneyAccountId,
        reason: deposit.reason,
        relatedFounderId: deposit.relatedFounderId ?? '',
        note: deposit.note ?? '',
      },
    };
  }

  return null;
}
