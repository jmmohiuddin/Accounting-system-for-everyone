import { Prisma, type Account, type CashFlowClass } from '@prisma/client';
import type { StatementDataDeps, StatementPeriod } from '../statement-data.js';
import { CASH_ROLES } from '../statement-support.js';
import {
  DIRECT_PRESENTATION_NOTE,
  FINANCING_TITLE,
  INVESTING_TITLE,
  NO_UNCLASSIFIED_MOVEMENT_NOTE,
  OPERATING_TITLE,
  UNCLASSIFIED_MOVEMENT_NOTE,
  UNCLASSIFIED_TITLE,
} from './notes.js';
import {
  addAmount,
  sectionOf,
  sumSections,
  totalOf,
  type AmountsByKey,
  type LineIdentity,
} from './sections.js';
import type { CashFlowActivity, DirectCashFlow } from './types.js';

/**
 * The DIRECT presentation (FR-154, TRD §5.8).
 *
 * ── The traversal ──────────────────────────────────────────────────────
 *
 * Journal LINES, grouped into their entries. An entry that touches no cash,
 * bank or wallet GL account is skipped entirely — a bill accrued or a
 * depreciation charge moved no money and belongs on no line of this
 * statement. For every entry that DOES touch cash, each of its non-cash
 * legs contributes to the sections, classified by that leg's own account's
 * `cashFlowClass`.
 *
 * Nothing here reads an account balance, and nothing here reads the
 * indirect presentation. Those are the two properties that make TR-RPT-01
 * worth asserting: two presentations that agree because one was computed
 * from the other prove nothing at all.
 *
 * ── TRD §5.8's compound-entry rule, and why this is it ─────────────────
 *
 * The specification is explicit that "the counter-account" is undefined for
 * a compound entry — a receipt split across several invoices, a disposal
 * with a gain — and states the rule: "the cash line's amount is apportioned
 * across the entry's non-cash lines PRO RATA BY AMOUNT, and each portion
 * takes that line's account's `cashFlowClass`".
 *
 * The implementation below apportions by taking each non-cash leg's own
 * `credit − debit`, which IS that rule, exactly, and with no rounding step
 * to lose a taka in. Every entry balances (BR-01), so
 *
 *     Σ over cash legs (debit − credit)  =  Σ over non-cash legs (credit − debit)
 *
 * — the weights already sum to the cash that moved, so multiplying by the
 * cash amount and dividing by the weight total would be multiplying by one.
 * Doing it that way would also introduce a division, and a division of
 * money across three legs does not generally come back to the same total.
 *
 * The apportionment is SIGNED, which the phrase "pro rata by amount" leaves
 * open and which matters. A sale of 1,200 settled net of a 200 discount
 * lands 1,000 in cash: signed weights place +1,200 against revenue and −200
 * against discounts, which is what happened. Weighting by magnitude would
 * place +857 and +143 — two receipts, one of which is a deduction, and a
 * revenue line overstated by the discount given.
 *
 * ── A transfer between money locations is not a cash flow ──────────────
 *
 * Moving 5,000 from the bank to the cash box has cash legs on both sides
 * and no non-cash leg at all, so it contributes nothing. That falls out of
 * the rule rather than being special-cased, which is the right way for it
 * to be true: the business's total cash did not change, and a statement of
 * the change in cash must not show it moving.
 */

const ACTIVITIES: readonly CashFlowActivity[] = [
  'OPERATING',
  'INVESTING',
  'FINANCING',
  'UNCLASSIFIED',
];

/** An account with no `cashFlowClass` is not guessed at. The chart's
 * classification is a deliberate, per-account, user-overridable decision
 * (FR-14), and defaulting an unclassified account into OPERATING here would
 * make a missing classification invisible — the statement would look
 * complete and be wrong in the one section a reader trusts most. */
function activityOf(account: Account): CashFlowActivity {
  const classification: CashFlowClass | null = account.cashFlowClass;
  return classification ?? 'UNCLASSIFIED';
}

function isCashAccount(account: Account): boolean {
  return account.systemRole !== null && CASH_ROLES.has(account.systemRole);
}

function emptyBuckets(): Map<CashFlowActivity, AmountsByKey> {
  return new Map(ACTIVITIES.map((activity) => [activity, new Map<string, Prisma.Decimal>()]));
}

async function collect(
  deps: StatementDataDeps,
  accountsById: Map<string, Account>,
  identities: Map<string, LineIdentity>,
  period: StatementPeriod,
): Promise<Map<CashFlowActivity, AmountsByKey>> {
  const buckets = emptyBuckets();

  const lines = await deps.journalLines.findManyWithEntryDate({
    journalEntry: { entryDate: { gte: period.startDate, lte: period.endDate } },
  });

  const byEntry = new Map<string, typeof lines>();
  for (const line of lines) {
    const group = byEntry.get(line.journalEntryId);
    if (group) group.push(line);
    else byEntry.set(line.journalEntryId, [line]);
  }

  for (const entryLines of byEntry.values()) {
    // An account a line points at that is not in the chart cannot be
    // classified, and cannot be silently treated as non-cash either. It is
    // an orphan reference — check 3 of the Verification Engine's job, not
    // this report's — so the line is left out of the cash test and out of
    // the contributions, and the movement tie-out below is what makes the
    // omission visible instead of quiet.
    const touchesCash = entryLines.some((line) => {
      const account = accountsById.get(line.accountId);
      return account !== undefined && isCashAccount(account);
    });
    if (!touchesCash) continue;

    for (const line of entryLines) {
      const account = accountsById.get(line.accountId);
      if (!account || isCashAccount(account)) continue;

      const contribution = line.credit.minus(line.debit);
      if (contribution.isZero()) continue;

      const activity = activityOf(account);
      identities.set(account.id, {
        accountId: account.id,
        accountCode: account.code,
        label: account.name,
      });
      addAmount(buckets.get(activity)!, account.id, contribution);
    }
  }

  return buckets;
}

export async function deriveDirectCashFlow(
  deps: StatementDataDeps,
  accountsById: Map<string, Account>,
  period: StatementPeriod,
  comparativePeriod: StatementPeriod | undefined,
): Promise<DirectCashFlow> {
  const identities = new Map<string, LineIdentity>();
  const [current, comparative] = await Promise.all([
    collect(deps, accountsById, identities, period),
    comparativePeriod
      ? collect(deps, accountsById, identities, comparativePeriod)
      : Promise.resolve(null),
  ]);

  const hasComparative = comparativePeriod !== undefined;
  const build = (activity: CashFlowActivity, title: string, note: string | null) =>
    sectionOf({
      activity,
      title,
      identities,
      current: current.get(activity) ?? new Map<string, Prisma.Decimal>(),
      comparative: comparative ? (comparative.get(activity) ?? new Map()) : null,
      note,
    });

  const operating = build('OPERATING', OPERATING_TITLE, null);
  const investing = build('INVESTING', INVESTING_TITLE, null);
  const financing = build('FINANCING', FINANCING_TITLE, null);

  // The unclassified section states which of its two situations it is in,
  // always. An empty section with no note reads as missing data; an empty
  // section that says every taka was placed is the reassurance the reader
  // came for.
  const unclassifiedAmounts = current.get('UNCLASSIFIED') ?? new Map<string, Prisma.Decimal>();
  const comparativeUnclassified = comparative
    ? (comparative.get('UNCLASSIFIED') ?? new Map())
    : null;
  const nothingUnplaced =
    totalOf(unclassifiedAmounts).isZero() &&
    (comparativeUnclassified === null || totalOf(comparativeUnclassified).isZero());
  const unclassified = build(
    'UNCLASSIFIED',
    UNCLASSIFIED_TITLE,
    nothingUnplaced ? NO_UNCLASSIFIED_MOVEMENT_NOTE : UNCLASSIFIED_MOVEMENT_NOTE,
  );

  return {
    presentationNote: DIRECT_PRESENTATION_NOTE,
    operating,
    investing,
    financing,
    unclassified,
    netChangeInCash: sumSections([operating, investing, financing, unclassified], hasComparative),
  };
}
