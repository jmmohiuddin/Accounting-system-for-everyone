import { Prisma, type Account } from '@prisma/client';
import { prisma as defaultPrisma } from '../../../lib/prisma.js';
import type { QueryClient } from '../../../repositories/shared/query-client.js';
import { splitReceiptAmount } from '../../client-due-service/due-calculation.js';
import { figureOf, isDebitNormal } from '../statement-support.js';
import type { AccountFigure, StatementDataDeps, StatementPeriod } from '../statement-data.js';
import { loadAccountMovements } from '../statement-data.js';
import {
  NON_CASH_EXPENSE_ROLES,
  addBacksFor,
  excludedSourceTypes,
  notReTimedSourceTypes,
} from './cash-basis-lens.js';
import type { CashBasisLens, CashBasisRepository, SettlementRecognition } from './types.js';

/**
 * The fetching half of the cash-basis lens: it reads the SAME ledger the
 * accrual statements read, filtered, and it never computes a balance of its
 * own beyond applying the normal-balance sign the whole module already
 * shares.
 *
 * Everything here rests on one sentence of TR-RPT-03 — cash basis is "a
 * filter over accrual data, not a separate ledger" — so there is deliberately
 * no query in this file that reads anything but `journal_lines`,
 * `journal_entries` and the two settlement subledgers that say when cash
 * moved.
 */

const ZERO = new Prisma.Decimal(0);

/** Only the Income Statement's own account set is re-timed. TR-RPT-03
 * defines a cash basis for REVENUE and EXPENSE and for nothing else — an
 * asset's balance is the same fact on either basis, and re-timing one would
 * be inventing a rule the requirement does not state. */
function isReTimed(account: Account): boolean {
  return account.type === 'REVENUE' || account.type === 'EXPENSE';
}

function isNonCashExpense(account: Account): boolean {
  return account.systemRole !== null && NON_CASH_EXPENSE_ROLES.has(account.systemRole);
}

/**
 * One account's movement over a period, restricted by an entry filter, in
 * the account's own normal direction.
 *
 * Deliberately the same shape as `statement-data.ts`'s `loadFilteredBalance`
 * — down to applying the sign HERE rather than pushing an entry-shaped
 * filter into Balance Engine, which every service in the system reads
 * balances through and which has no business knowing what a report basis is.
 * The sign convention itself is `isDebitNormal`, imported, never a second
 * copy.
 */
async function filteredMovement(
  deps: StatementDataDeps,
  account: Account,
  period: StatementPeriod,
  entryFilter: Prisma.JournalEntryWhereInput,
): Promise<Prisma.Decimal> {
  const { debit, credit } = await deps.journalLines.aggregateDebitCredit({
    accountId: account.id,
    journalEntry: {
      entryDate: { gte: period.startDate, lte: period.endDate },
      ...entryFilter,
    },
  });
  return isDebitNormal(account.type) ? debit.minus(credit) : credit.minus(debit);
}

/**
 * Every entry a cash-basis read must not see.
 *
 * `sourceType` is NULL for entries written before the provenance columns
 * existed and for hand-entered ones, and those are KEPT — hence the explicit
 * `OR`, rather than a bare `notIn` which SQL would evaluate as UNKNOWN for a
 * NULL and silently drop every one of them. That single missing branch would
 * make a cash-basis Income Statement omit every manual entry in the book,
 * which is the opposite of what a cash basis does with one.
 */
function cashBasisEntryFilter(): Prisma.JournalEntryWhereInput {
  return {
    OR: [{ sourceType: null }, { sourceType: { notIn: excludedSourceTypes() } }],
  };
}

/**
 * Rows in exactly the shape `buildIncomeStatement` already classifies, with
 * every revenue and expense figure re-timed onto a cash basis.
 *
 * Accounts outside the re-timed set keep their accrual movement untouched
 * and are simply not reported by the Income Statement — see `isReTimed`.
 * Returning them unchanged rather than omitting them keeps this function
 * interchangeable with `loadAccountMovements`, which is what lets one
 * builder serve both bases instead of two builders drifting apart.
 */
export async function loadCashBasisMovements(
  deps: StatementDataDeps,
  repository: CashBasisRepository,
  period: StatementPeriod,
  comparativePeriod?: StatementPeriod,
): Promise<{ rows: AccountFigure[]; lens: CashBasisLens; comparativeLens: CashBasisLens | null }> {
  const accrualRows = await loadAccountMovements(deps, period, comparativePeriod);

  const [current, comparative] = await Promise.all([
    readOnePeriod(deps, repository, accrualRows, period, (row) => row.figure.amount),
    comparativePeriod
      ? readOnePeriod(
          deps,
          repository,
          accrualRows,
          comparativePeriod,
          (row) => row.figure.comparativeAmount ?? ZERO,
        )
      : Promise.resolve(null),
  ]);

  const rows = accrualRows.map((row) => ({
    account: row.account,
    figure: figureOf(
      current.amountByAccountId.get(row.account.id) ?? row.figure.amount,
      comparative
        ? (comparative.amountByAccountId.get(row.account.id) ??
            row.figure.comparativeAmount ??
            ZERO)
        : null,
    ),
  }));

  return { rows, lens: current.lens, comparativeLens: comparative?.lens ?? null };
}

/**
 * One period's worth of the lens.
 *
 * Three reads per re-timed account, run concurrently, and each answers a
 * question the other two cannot:
 *
 *   FILTERED     the movement that survives the basis filter — the "same
 *                ledger, filtered" half of TR-RPT-03.
 *   NOT-RE-TIMED the subset removed as an accrual whose eventual cash leg
 *                this build does not re-time, so the statement can report
 *                the figure instead of quietly understating by it.
 *   (accrual)    already loaded once for every account by the caller, and
 *                reused rather than re-read, so the "removed" figure is the
 *                difference between two numbers this function definitely
 *                agrees with itself about.
 *
 * N+1 by nature and concurrent for the same reason `loadAccountBalances`
 * documents: results map to accounts by array position from a single
 * `Promise.all`, which preserves input order. The re-timed set is REVENUE
 * and EXPENSE only, so this is a few dozen queries against a chart of
 * forty-odd accounts, not a scan.
 */
async function readOnePeriod(
  deps: StatementDataDeps,
  repository: CashBasisRepository,
  accrualRows: AccountFigure[],
  period: StatementPeriod,
  accrualAmountOf: (row: AccountFigure) => Prisma.Decimal,
): Promise<{ amountByAccountId: Map<string, Prisma.Decimal>; lens: CashBasisLens }> {
  const reTimed = accrualRows.filter((row) => isReTimed(row.account));

  const [filtered, notReTimed, settlements] = await Promise.all([
    Promise.all(
      reTimed.map((row) =>
        isNonCashExpense(row.account)
          ? // TR-RPT-03 category 1, applied at the account rather than
            // through the treatment table: depreciation carries the same
            // `sourceType: 'ASSET'` as an asset PURCHASE, and a purchase is
            // a real cash event. Which account was hit is the distinction
            // that matters, so the figure is forced to zero here rather than
            // filtered by provenance.
            Promise.resolve(ZERO)
          : filteredMovement(deps, row.account, period, cashBasisEntryFilter()),
      ),
    ),
    Promise.all(
      reTimed.map((row) =>
        filteredMovement(deps, row.account, period, {
          sourceType: { in: notReTimedSourceTypes() },
        }),
      ),
    ),
    repository.findSettlements(period),
  ]);

  const addBacks = addBacksFor(settlements);

  const amountByAccountId = new Map<string, Prisma.Decimal>();
  let revenueRemoved = ZERO;
  let expenseRemoved = ZERO;
  let nonCashExpenseExcluded = ZERO;
  let notYetReTimedTotal = ZERO;

  for (const [index, row] of reTimed.entries()) {
    const accrual = accrualAmountOf(row);
    const survives = filtered[index]!;
    const addBack = addBacks.byAccountId.get(row.account.id) ?? ZERO;

    amountByAccountId.set(row.account.id, survives.plus(addBack));

    const removed = accrual.minus(survives);
    if (isNonCashExpense(row.account)) {
      nonCashExpenseExcluded = nonCashExpenseExcluded.plus(removed);
    } else if (row.account.type === 'REVENUE') {
      revenueRemoved = revenueRemoved.plus(removed);
    } else {
      expenseRemoved = expenseRemoved.plus(removed);
    }
    notYetReTimedTotal = notYetReTimedTotal.plus(notReTimed[index]!);
  }

  return {
    amountByAccountId,
    lens: {
      addBackByAccountId: addBacks.byAccountId,
      unattributed: addBacks.unattributed,
      adjustments: {
        revenueRemoved,
        revenueAddedBack: addBacks.revenueAddedBack,
        expenseRemoved,
        expenseAddedBack: addBacks.expenseAddedBack,
        nonCashExpenseExcluded,
        notYetReTimed: notYetReTimedTotal,
      },
    },
  };
}

/**
 * The settlements a period's cash basis adds back, read straight from the
 * two subledgers TR-RPT-03 names.
 *
 * The recognition weights come from the invoice's or bill's OWN JOURNAL
 * ENTRY — its revenue or expense lines, netted per account — rather than
 * from `Invoice.revenueAccountId`. An invoice may resolve a different
 * revenue account per line, and its posting is where that resolution already
 * happened; reading the ledger back means the add-back lands on exactly the
 * accounts the recognition used instead of on a second answer derived a
 * different way.
 */
export class PrismaCashBasisRepository implements CashBasisRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async findSettlements(period: StatementPeriod): Promise<SettlementRecognition[]> {
    const entryDate = { gte: period.startDate, lte: period.endDate };

    const [receipts, payments] = await Promise.all([
      this.db.receipt.findMany({
        where: { journalEntry: { entryDate } },
        select: {
          amount: true,
          invoice: true,
          journalEntryId: true,
          journalEntry: { select: { entryDate: true, sourceType: true } },
        },
      }),
      this.db.payment.findMany({
        where: { journalEntry: { entryDate } },
        select: {
          amount: true,
          bill: { select: { journalEntryId: true } },
          journalEntryId: true,
          journalEntry: { select: { entryDate: true, sourceType: true } },
        },
      }),
    ]);

    const recognitionEntryIds = [
      ...receipts.map((receipt) => receipt.invoice.journalEntryId),
      ...payments.map((payment) => payment.bill.journalEntryId),
    ].filter((id): id is string => id !== null);

    const weights = await this.readRecognitionWeights(recognitionEntryIds);

    return [
      ...receipts.map<SettlementRecognition>((receipt) => ({
        kind: 'RECEIPT',
        settlementEntryId: receipt.journalEntryId,
        entryDate: receipt.journalEntry.entryDate,
        sourceType: receipt.journalEntry.sourceType,
        // VAT collected on a client's behalf was never revenue on either
        // basis. The SAME split the old cash-basis `recordReceipt` used and
        // the migration's gate still uses — not re-derived here, because the
        // gate's claim is that this figure is unchanged.
        cashAmount: splitReceiptAmount(receipt.amount, receipt.invoice).revenuePortion,
        recognitionWeights: weights.get(receipt.invoice.journalEntryId ?? '') ?? [],
      })),
      ...payments.map<SettlementRecognition>((payment) => ({
        kind: 'PAYMENT',
        settlementEntryId: payment.journalEntryId,
        entryDate: payment.journalEntry.entryDate,
        sourceType: payment.journalEntry.sourceType,
        cashAmount: payment.amount,
        recognitionWeights: weights.get(payment.bill.journalEntryId ?? '') ?? [],
      })),
    ];
  }

  /** Each recognition entry's revenue/expense lines, netted per account, in
   * that family's natural direction — credit-minus-debit for revenue,
   * debit-minus-credit for expense, so a credit note reduces the weight of
   * the account it was raised against instead of adding to it. */
  private async readRecognitionWeights(
    entryIds: string[],
  ): Promise<Map<string, { accountId: string; amount: Prisma.Decimal }[]>> {
    const weights = new Map<string, { accountId: string; amount: Prisma.Decimal }[]>();
    if (entryIds.length === 0) return weights;

    const lines = await this.db.journalLine.findMany({
      where: {
        journalEntryId: { in: [...new Set(entryIds)] },
        account: { type: { in: ['REVENUE', 'EXPENSE'] } },
      },
      select: {
        journalEntryId: true,
        accountId: true,
        debit: true,
        credit: true,
        account: { select: { type: true } },
      },
    });

    for (const line of lines) {
      const amount =
        line.account.type === 'REVENUE'
          ? line.credit.minus(line.debit)
          : line.debit.minus(line.credit);
      // A zero or negative weight would make the proportional split
      // meaningless (and could hand a negative share to an account that
      // received nothing), so only positive recognition survives as a weight.
      if (amount.lessThanOrEqualTo(0)) continue;

      const bucket = weights.get(line.journalEntryId) ?? [];
      const existing = bucket.find((entry) => entry.accountId === line.accountId);
      if (existing) {
        existing.amount = existing.amount.plus(amount);
      } else {
        bucket.push({ accountId: line.accountId, amount });
      }
      weights.set(line.journalEntryId, bucket);
    }

    return weights;
  }
}

export const cashBasisRepository = new PrismaCashBasisRepository();
