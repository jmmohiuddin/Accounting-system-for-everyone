import { Prisma, type Account, type MoneyAccount } from '@prisma/client';
import type {
  EntryContext,
  EntryOrigin,
  JournalLineWithNames,
} from '../../repositories/entry-context-repository/types.js';
import type {
  EntryBalanceScope,
  EntryEffectDirection,
  EntryLineExplanation,
  EntryParty,
  ExplainedSentence,
} from './types.js';

/**
 * Every sentence the confirmation layer can say, in one file.
 *
 * Two rules govern all of it:
 *
 *  - **GAC-06.** Not one string here contains "debit", "credit",
 *    "journal", "ledger", "entry type", or a four-digit account code.
 *    Where a name is needed, it is the name the business itself gave the
 *    account or the Money Location (R-11: nothing in the engine knows a
 *    code). The word "account" survives only inside a founder-chosen name
 *    like "Bank Account(s)" — never as vocabulary this module supplies.
 *  - **FR-186.** The wording is written for this product. Nothing is
 *    lifted from a textbook, and no sentence explains bookkeeping as a
 *    discipline; each one says what happened to this business's money.
 *
 * Everything in this module is PURE — names and figures in, English out.
 * It never reads the database, which is what makes the whole vocabulary
 * unit-testable without one.
 */

/** The single token a client replaces with the formatted figure. Kept as
 * a constant so a typo in one sentence can't silently ship a literal
 * "{amount}" to a founder — every writer below uses this. */
export const AMOUNT_TOKEN = '{amount}';

function sentence(text: string, amount: Prisma.Decimal | null = null): ExplainedSentence {
  return { text, amount };
}

// ── Reading the entry ───────────────────────────────────────────────────

/**
 * What the entry did with actual money, which is the only question a
 * founder is really asking. Four answers cover every posting the system
 * can produce: money came in, money went out, money moved between two of
 * your own places, or no money moved at all (an invoice raised, a bill
 * recorded — a promise, not a payment).
 */
export type EntryShape = 'MONEY_IN' | 'MONEY_OUT' | 'TRANSFER' | 'NO_MONEY';

export interface EntryMovement {
  shape: EntryShape;
  /** The one figure the headline states. Always taken from the posted
   * lines themselves, never from anything a form supplied. */
  amount: Prisma.Decimal;
  /** Money Locations money arrived in, and money left. */
  into: MoneyAccount[];
  outOf: MoneyAccount[];
}

export function readMovement(lines: JournalLineWithNames[]): EntryMovement {
  const into: MoneyAccount[] = [];
  const outOf: MoneyAccount[] = [];
  let arrived = new Prisma.Decimal(0);
  let left = new Prisma.Decimal(0);

  for (const { line, moneyAccount } of lines) {
    if (!moneyAccount) continue;
    const net = line.debit.minus(line.credit);
    if (net.greaterThan(0)) {
      into.push(moneyAccount);
      arrived = arrived.plus(net);
    } else if (net.lessThan(0)) {
      outOf.push(moneyAccount);
      left = left.plus(net.abs());
    }
  }

  if (into.length > 0 && outOf.length > 0) {
    return { shape: 'TRANSFER', amount: arrived, into, outOf };
  }
  if (into.length > 0) {
    return { shape: 'MONEY_IN', amount: arrived, into, outOf };
  }
  if (outOf.length > 0) {
    return { shape: 'MONEY_OUT', amount: left, into, outOf };
  }
  // No money moved. The entry's size is one side of it — the two sides
  // are equal by construction (Trigger 1 refuses anything else), so
  // either one is "the amount", and the debit side is the conventional
  // pick for a total.
  const total = lines.reduce((sum, { line }) => sum.plus(line.debit), new Prisma.Decimal(0));
  return { shape: 'NO_MONEY', amount: total, into, outOf };
}

/** "Bank" — or "Bank and Petty Cash" when an action genuinely spanned
 * two places. Deliberately not an Oxford-comma list builder: a posting
 * touching three Money Locations at once does not exist in this product,
 * and inventing prose for it would be untested prose. */
function nameList(accounts: MoneyAccount[]): string {
  return accounts.map((account) => account.name).join(' and ');
}

/** ASSET and EXPENSE grow on the debit side; everything else grows on the
 * credit side. Restated here rather than imported from Balance Engine on
 * purpose: this is a PRESENTATION decision about which way to point an
 * arrow, and it must not become a second caller that could quietly change
 * how a balance is computed. The convention itself is standard
 * double-entry, not an N-FOS rule. */
function isDebitNormal(account: Account): boolean {
  return account.type === 'ASSET' || account.type === 'EXPENSE';
}

/** UP means the thing this line names got bigger; DOWN, smaller. Stated
 * in the account's OWN direction, so "more money customers owe you" and
 * "more that the business owes" both read as UP — which is what a
 * founder means by the word. */
export function readDirection(entry: JournalLineWithNames): EntryEffectDirection {
  const grew = isDebitNormal(entry.account)
    ? entry.line.debit.greaterThan(entry.line.credit)
    : entry.line.credit.greaterThan(entry.line.debit);
  return grew ? 'UP' : 'DOWN';
}

export function readLineAmount(entry: JournalLineWithNames): Prisma.Decimal {
  return entry.line.debit.greaterThan(entry.line.credit)
    ? entry.line.debit.minus(entry.line.credit)
    : entry.line.credit.minus(entry.line.debit);
}

/** The income-side roles that live on an account typed OTHER rather than
 * REVENUE (the seeded Other Income is the standing example). Grouped so
 * money earned reads as money earned wherever the chart files it. */
const INCOME_ROLES = new Set(['OTHER_INCOME', 'INTEREST_INCOME', 'GAIN_ON_DISPOSAL']);

function isIncome(account: Account): boolean {
  return (
    account.type === 'REVENUE' ||
    (account.systemRole !== null && INCOME_ROLES.has(account.systemRole))
  );
}

// ── Writing about one line ("explain this", FR-33) ──────────────────────

/**
 * One posted line as one sentence. The account's own name carries the
 * meaning; the sentence carries the effect and, where it is not obvious,
 * a clause saying why anyone should care.
 */
export function writeLineExplanation(entry: JournalLineWithNames): EntryLineExplanation {
  const direction = readDirection(entry);
  const amount = readLineAmount(entry);
  return {
    lineId: entry.line.id,
    accountId: entry.account.id,
    accountName: entry.account.name,
    moneyAccountId: entry.line.moneyAccountId,
    direction,
    amount,
    sentence: sentence(writeLineText(entry, direction), amount),
  };
}

function writeLineText(entry: JournalLineWithNames, direction: EntryEffectDirection): string {
  const { account, moneyAccount } = entry;
  const up = direction === 'UP';

  if (moneyAccount) {
    return up
      ? `Your ${moneyAccount.name} went up by ${AMOUNT_TOKEN}.`
      : `Your ${moneyAccount.name} went down by ${AMOUNT_TOKEN}.`;
  }

  const name = account.name;
  const moved = up ? `${name} went up by ${AMOUNT_TOKEN}` : `${name} went down by ${AMOUNT_TOKEN}`;

  if (account.systemRole === 'ACCOUNTS_RECEIVABLE') {
    return up
      ? `${moved} — that is more money your customers owe you.`
      : `${moved} — a customer has now settled that much of what they owed.`;
  }
  if (account.systemRole === 'ACCOUNTS_PAYABLE') {
    return up
      ? `${moved} — that is more money you owe your suppliers.`
      : `${moved} — you owe your suppliers that much less now.`;
  }
  if (account.type === 'EXPENSE') {
    return up
      ? `${moved} — this is what the money was spent on.`
      : `${moved} — that much has come back off what you had spent.`;
  }
  if (isIncome(account)) {
    return up
      ? `${moved} — this is money the business earned.`
      : `${moved} — that much has come off what the business earned.`;
  }
  if (account.type === 'ASSET') {
    return up
      ? `${moved} — the business holds that much more.`
      : `${moved} — the business holds that much less.`;
  }
  if (account.type === 'LIABILITY') {
    return up
      ? `${moved} — that is more that the business owes.`
      : `${moved} — the business owes that much less.`;
  }
  if (account.type === 'EQUITY') {
    return up
      ? `${moved} — the owners' stake in the business grew.`
      : `${moved} — the owners' stake in the business shrank.`;
  }
  return `${moved}.`;
}

// ── Writing about where things stand now ────────────────────────────────

/**
 * The resulting position, in words. `balance` always arrives from the
 * Balance Engine — this function never adds anything up, it only decides
 * how to say the number it was handed.
 */
export function writeBalanceSentence(
  scope: EntryBalanceScope,
  name: string,
  account: Account | null,
  balance: Prisma.Decimal,
): ExplainedSentence {
  if (scope === 'MONEY_LOCATION' || !account) {
    return sentence(`Your ${name} balance is now ${AMOUNT_TOKEN}.`, balance);
  }

  if (account.systemRole === 'ACCOUNTS_RECEIVABLE') {
    return sentence(
      `${name} now stands at ${AMOUNT_TOKEN} — that is everything your customers still owe you.`,
      balance,
    );
  }
  if (account.systemRole === 'ACCOUNTS_PAYABLE') {
    return sentence(
      `${name} now stands at ${AMOUNT_TOKEN} — that is everything you still owe your suppliers.`,
      balance,
    );
  }
  if (account.type === 'EXPENSE') {
    return sentence(`You have spent ${AMOUNT_TOKEN} on ${name} so far.`, balance);
  }
  if (isIncome(account)) {
    return sentence(`${name} now adds up to ${AMOUNT_TOKEN}.`, balance);
  }
  if (account.type === 'LIABILITY') {
    return sentence(`You still owe ${AMOUNT_TOKEN} under ${name}.`, balance);
  }
  return sentence(`${name} now stands at ${AMOUNT_TOKEN}.`, balance);
}

// ── Writing the headline ────────────────────────────────────────────────

/**
 * What changed, in one sentence (FR-32). Read in order: a correction
 * announces itself first, then the register that produced the entry gets
 * to name the person on the other side, then the shape of the money
 * movement carries the rest. The last branch is a real fallback, not a
 * placeholder — a chart the founder extended themselves can produce a
 * posting nothing here recognises, and "You recorded {amount}." is still
 * true and still jargon-free.
 */
export function writeHeadline(context: EntryContext, movement: EntryMovement): ExplainedSentence {
  const { entry, origin } = context;
  const { amount } = movement;
  const into = nameList(movement.into);
  const outOf = nameList(movement.outOf);

  if (entry.entryType === 'REVERSAL') {
    return sentence(`You undid an earlier entry worth ${AMOUNT_TOKEN}.`, amount);
  }

  switch (movement.shape) {
    case 'TRANSFER':
      return sentence(`You moved ${AMOUNT_TOKEN} from ${outOf} to ${into}.`, amount);

    case 'MONEY_OUT': {
      if (origin?.kind === 'PAYMENT') {
        return sentence(`You paid ${origin.vendorName} ${AMOUNT_TOKEN} from ${outOf}.`, amount);
      }
      if (origin?.kind === 'OFFICE_EXPENSE') {
        return sentence(`You paid ${AMOUNT_TOKEN} from ${outOf} for ${origin.category}.`, amount);
      }
      if (entry.entryType === 'CAPITAL_RETURN') {
        return sentence(
          `You returned ${AMOUNT_TOKEN} of invested money to an owner, from ${outOf}.`,
          amount,
        );
      }
      if (entry.entryType === 'PROFIT_WITHDRAWAL') {
        return sentence(`You paid out ${AMOUNT_TOKEN} of profit from ${outOf}.`, amount);
      }
      if (entry.entryType === 'FOUNDER_LOAN_REPAYMENT') {
        return sentence(`You repaid ${AMOUNT_TOKEN} of an owner's loan from ${outOf}.`, amount);
      }
      if (entry.entryType === 'ASSET_CONVERSION') {
        return sentence(
          `You bought something the business will keep, for ${AMOUNT_TOKEN} from ${outOf}.`,
          amount,
        );
      }
      return sentence(`You paid ${AMOUNT_TOKEN} from ${outOf}.`, amount);
    }

    case 'MONEY_IN': {
      if (origin?.kind === 'RECEIPT') {
        return sentence(
          `${origin.clientName} paid you ${AMOUNT_TOKEN}, and it went into ${into}.`,
          amount,
        );
      }
      if (origin?.kind === 'MONEY_DEPOSIT') {
        return writeMoneyDepositHeadline(origin, into, amount);
      }
      if (entry.entryType === 'CAPITAL_CONTRIBUTION') {
        return sentence(
          `An owner put ${AMOUNT_TOKEN} into the business, and it went into ${into}.`,
          amount,
        );
      }
      if (entry.entryType === 'FOUNDER_LOAN') {
        return sentence(
          `An owner lent the business ${AMOUNT_TOKEN}, received into ${into}.`,
          amount,
        );
      }
      return sentence(`You received ${AMOUNT_TOKEN} into ${into}.`, amount);
    }

    case 'NO_MONEY': {
      if (origin?.kind === 'INVOICE_ISSUE') {
        return sentence(`You invoiced ${origin.clientName} ${AMOUNT_TOKEN}.`, amount);
      }
      if (origin?.kind === 'BILL_RECORD') {
        return sentence(
          `You recorded a bill from ${origin.vendorName} for ${AMOUNT_TOKEN}.`,
          amount,
        );
      }
      return sentence(`You recorded ${AMOUNT_TOKEN}.`, amount);
    }
  }
}

function writeMoneyDepositHeadline(
  origin: Extract<EntryOrigin, { kind: 'MONEY_DEPOSIT' }>,
  into: string,
  amount: Prisma.Decimal,
): ExplainedSentence {
  const who = origin.founderName ?? 'An owner';
  switch (origin.reason) {
    case 'OWNER_CAPITAL':
      return sentence(
        `${who} put ${AMOUNT_TOKEN} into the business, and it went into ${into}.`,
        amount,
      );
    case 'FOUNDER_LOAN':
      return sentence(`${who} lent the business ${AMOUNT_TOKEN}, received into ${into}.`, amount);
    case 'CLIENT_PAYMENT':
      return sentence(`A client paid you ${AMOUNT_TOKEN}, and it went into ${into}.`, amount);
    default:
      return sentence(`You received ${AMOUNT_TOKEN} into ${into}.`, amount);
  }
}

// ── Writing the notes that must be read without asking ──────────────────

/**
 * The handful of things a founder will otherwise get wrong. Two are
 * requirements in their own right: a receipt is not new income (FR-73),
 * and moving your own money is neither income nor an expense (FR-21).
 * Both are counted twice by intuition and once by the books, which is
 * exactly the misunderstanding the confirmation layer exists to head off.
 */
export function writeNotes(context: EntryContext, movement: EntryMovement): string[] {
  const notes: string[] = [];

  if (context.entry.entryType === 'REVERSAL') {
    notes.push(
      'Nothing was erased. The original stays in your records and this correction sits ' +
        'beside it, so the history still reads true.',
    );
  }

  if (context.origin?.kind === 'RECEIPT') {
    // FR-73 states this sentence as the requirement, not as a suggestion.
    notes.push(
      "This isn't new income — you already counted this sale when you invoiced. This is " +
        'the money arriving.',
    );
  }

  if (movement.shape === 'TRANSFER' || context.entry.entryType === 'TRANSFER') {
    // FR-21.
    notes.push(
      'This is not income and it is not an expense. The same money simply sits somewhere ' +
        'else now — the total you hold has not changed.',
    );
  }

  if (context.origin?.kind === 'INVOICE_ISSUE') {
    notes.push(
      'You have counted this sale now, at the moment you invoiced it. When the client pays, ' +
        'that will be the money arriving, not a second sale.',
    );
  }

  return notes;
}

// ── The supporting facts the confirmation names ─────────────────────────

/**
 * What the money was for, in the business's own words (PRD §16.2 requires
 * the confirmation to name the category). The Office Expense register
 * keeps its own founder-typed category, which beats any account name;
 * otherwise it is the name of whichever account the money was spent on or
 * earned through. A transfer has no category, and saying it had one would
 * be a small lie.
 */
export function readCategoryName(context: EntryContext, movement: EntryMovement): string | null {
  if (context.origin?.kind === 'OFFICE_EXPENSE') {
    return context.origin.category;
  }
  if (movement.shape === 'TRANSFER') {
    return null;
  }
  const categoryLine = context.lines.find(
    ({ line, account }) =>
      line.moneyAccountId === null && (account.type === 'EXPENSE' || isIncome(account)),
  );
  return categoryLine?.account.name ?? null;
}

/** The single Money Location the action ran through, when there was one.
 * A transfer has two by definition, so it names neither here — its
 * headline already names both, in order. */
export function readMoneyLocationName(movement: EntryMovement): string | null {
  if (movement.shape === 'TRANSFER') return null;
  const touched = [...movement.into, ...movement.outOf];
  return touched.length === 1 ? (touched[0]?.name ?? null) : null;
}

/** Who the other side was. Only a register knows this — the generic
 * posting forms record a category, not a counterparty. */
export function readParty(origin: EntryOrigin | null): EntryParty | null {
  if (!origin) return null;
  switch (origin.kind) {
    case 'RECEIPT':
    case 'INVOICE_ISSUE':
      return { kind: 'CLIENT', id: origin.clientId, name: origin.clientName };
    case 'PAYMENT':
    case 'BILL_RECORD':
      return { kind: 'VENDOR', id: origin.vendorId, name: origin.vendorName };
    case 'MONEY_DEPOSIT':
      return origin.founderId && origin.founderName
        ? { kind: 'OWNER', id: origin.founderId, name: origin.founderName }
        : null;
    default:
      return null;
  }
}
