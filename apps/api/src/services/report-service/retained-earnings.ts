import { Prisma, type Account } from '@prisma/client';
import { ValidationError } from '../../errors/AppError.js';
import {
  loadAccountBalances,
  loadPeriodDebitCredit,
  retainedEarningsBlockOf,
  type AccountFigure,
  type StatementDataDeps,
  type StatementPeriod,
} from './statement-data.js';
import {
  RETAINED_EARNINGS_NOTES,
  addFigures,
  figureOf,
  instantBefore,
  makeHeader,
  refuseCashBasis,
  subtractFigures,
  sumFigures,
  zeroFigure,
} from './statement-support.js';
import type {
  IncomeStatementReport,
  OwnerRetainedEarningsLine,
  PeriodStatementInput,
  StatementOfRetainedEarningsReport,
} from './types.js';

/**
 * Statement of Retained Earnings (FR-153, AC-164…AC-166, formula F-10).
 *
 *     Beginning Retained Earnings + Net Income − Distributions
 *         = Ending Retained Earnings
 *
 * ── It is the bridge, and that framing is the requirement ──────────────
 *
 * AC-165: this statement CONSUMES net income from the Income Statement and
 * PRODUCES the retained-earnings figure the Balance Sheet needs. Presented
 * as four numbers in a box it would be arithmetically correct and would
 * miss the entire point — the reason it exists is that it is the only
 * place the reader can see how a period's performance becomes a position.
 * So `bridge` names both neighbours explicitly, and `netIncome` is taken
 * from the Income Statement object itself rather than recomputed: two
 * derivations of net income that could disagree would break the bridge in
 * the one way nobody would notice.
 *
 * ── What "retained earnings" means in this chart ───────────────────────
 *
 * Broader than the Retained Earnings account alone — see
 * `retainedEarningsBlockOf`, which is the single shared definition the
 * Balance Sheet also uses.
 *
 * ── Why `otherMovements` exists ────────────────────────────────────────
 *
 * F-10 explains the movement completely only when nothing else touched
 * retained earnings during the period. A formal equity adjustment posted
 * straight to the Retained Earnings account would leave a residual, and
 * folding it into net income or into distributions would make one of those
 * lines a lie. It is reported as its own line, and `rollForwardTiesOut`
 * says plainly whether the pure formula reached the ledger's own ending
 * figure.
 */
export async function buildStatementOfRetainedEarnings(
  deps: StatementDataDeps,
  input: PeriodStatementInput,
  incomeStatement: IncomeStatementReport,
  generatedAt: Date,
): Promise<StatementOfRetainedEarningsReport> {
  if (input.basis === 'CASH') refuseCashBasis('Statement of Retained Earnings');
  const { startDate, endDate, comparativeStartDate, comparativeEndDate } = input;
  if (startDate > endDate) {
    throw new ValidationError('The start date comes after the end date. Swap the two.');
  }

  const hasComparative = comparativeStartDate !== undefined && comparativeEndDate !== undefined;
  const period: StatementPeriod = { startDate, endDate };
  const comparativePeriod: StatementPeriod | undefined = hasComparative
    ? { startDate: comparativeStartDate, endDate: comparativeEndDate }
    : undefined;

  // Opening position is the END of the day before the period starts — one
  // millisecond back, never one day (see `instantBefore`), or the opening
  // figure would silently disagree with the prior period's closing figure
  // by exactly one day of postings.
  const [openingRows, closingRows] = await Promise.all([
    loadAccountBalances(
      deps,
      instantBefore(startDate),
      comparativePeriod ? instantBefore(comparativePeriod.startDate) : undefined,
    ),
    loadAccountBalances(deps, endDate, comparativePeriod?.endDate),
  ]);

  const beginningRetainedEarnings = retainedEarningsBlockOf(openingRows, hasComparative);
  const endingRetainedEarnings = retainedEarningsBlockOf(closingRows, hasComparative);
  const netIncome = incomeStatement.netIncome;

  const owners = await buildOwnerLines(
    deps,
    openingRows,
    closingRows,
    period,
    comparativePeriod,
    hasComparative,
  );

  const distributions = sumFigures(
    owners.map((owner) => owner.distributions),
    hasComparative,
  );

  // Whatever the formula does not explain. Derived by difference against
  // the ledger's own ending figure, so the statement can never present an
  // ending balance the Balance Sheet disagrees with — the residual moves,
  // not the total.
  const otherMovements = addFigures(
    subtractFigures(subtractFigures(endingRetainedEarnings, beginningRetainedEarnings), netIncome),
    distributions,
  );
  const rollForwardTiesOut = otherMovements.amount.isZero();

  return {
    header: makeHeader({
      statement: 'STATEMENT_OF_RETAINED_EARNINGS',
      // Refused for CASH above. This statement's opening and closing figures
      // are POSITIONS — the retained earnings balance on a day — which no
      // cash filter is defined for, so a version whose middle line was
      // re-timed and whose two ends were not would be internally
      // inconsistent in a way no reader could see.
      basis: 'ACCRUAL',
      title: 'Statement of Retained Earnings',
      periodStart: startDate,
      periodEnd: endDate,
      comparativePeriodStart: comparativeStartDate,
      comparativePeriodEnd: comparativeEndDate,
      generatedAt,
    }),
    beginningRetainedEarnings,
    netIncome,
    distributions,
    otherMovements,
    endingRetainedEarnings,
    formula: formulaSentence(
      beginningRetainedEarnings.amount,
      netIncome.amount,
      distributions.amount,
      otherMovements.amount,
      endingRetainedEarnings.amount,
    ),
    rollForwardTiesOut,
    owners,
    bridge: {
      fromStatement: 'INCOME_STATEMENT',
      fromPeriodStart: startDate,
      fromPeriodEnd: endDate,
      netIncomeConsumed: netIncome.amount,
      toStatement: 'BALANCE_SHEET',
      toAsOf: endDate,
      retainedEarningsProduced: endingRetainedEarnings.amount,
      explanation:
        `The Income Statement for this period ends at net income of ${fmt(netIncome.amount)}. ` +
        'That figure does not stay on the Income Statement — it arrives here, is reduced by ' +
        `whatever the owners took out (${fmt(distributions.amount)}), and leaves as retained ` +
        `earnings of ${fmt(endingRetainedEarnings.amount)}, which is the equity figure the ` +
        'Balance Sheet carries at this date. This statement is the only place that journey is ' +
        'visible: performance over a period becoming position at a point in time.',
    },
    notes: [...RETAINED_EARNINGS_NOTES],
  };
}

/**
 * FR-153: per owner where there are several — and there are always exactly
 * two here (SEC-01).
 *
 * Each owner's line is built from the RAW debit and credit totals on their
 * Profit Share account, never from its net movement. A net movement of
 * zero could be a quiet period or a full year's earnings entirely
 * withdrawn, and the roll-forward's whole job is to tell those apart.
 */
async function buildOwnerLines(
  deps: StatementDataDeps,
  openingRows: AccountFigure[],
  closingRows: AccountFigure[],
  period: StatementPeriod,
  comparativePeriod: StatementPeriod | undefined,
  hasComparative: boolean,
): Promise<OwnerRetainedEarningsLine[]> {
  const founders = await deps.founders.findAll();
  const openingById = new Map(openingRows.map((row) => [row.account.id, row.figure]));
  const closingById = new Map(closingRows.map((row) => [row.account.id, row.figure]));

  const drawingsAccounts = new Map<string, Account>();
  for (const row of openingRows) {
    if (row.account.systemRole === 'OWNER_DRAWINGS' && row.account.founderId) {
      drawingsAccounts.set(row.account.founderId, row.account);
    }
  }

  const lines: OwnerRetainedEarningsLine[] = [];
  for (const founder of founders) {
    const account = drawingsAccounts.get(founder.id);
    if (!account) continue;

    const [current, comparative] = await Promise.all([
      ownerMovement(deps, account.id, period),
      comparativePeriod
        ? ownerMovement(deps, account.id, comparativePeriod)
        : Promise.resolve(null),
    ]);

    const beginningBalance = openingById.get(account.id) ?? zeroFigure(hasComparative);
    const endingBalance = closingById.get(account.id) ?? zeroFigure(hasComparative);
    const earningsAllocated = figureOf(current.credits, comparative?.credits ?? null);
    const distributions = figureOf(current.distributions, comparative?.distributions ?? null);

    lines.push({
      founderId: founder.id,
      founderName: founder.name,
      beginningBalance,
      earningsAllocated,
      distributions,
      otherMovements: addFigures(
        subtractFigures(subtractFigures(endingBalance, beginningBalance), earningsAllocated),
        distributions,
      ),
      endingBalance,
    });
  }
  return lines;
}

/**
 * Credits are earnings arriving; debits — with one exclusion — are money
 * leaving.
 *
 * The exclusion matters, because a distribution line that quietly counted
 * it would misstate what an owner actually took: CLOSING entries move
 * earnings between equity accounts, and nothing leaves the business.
 *
 * There used to be a second exclusion, for LOSS_ALLOCATION — a debit that
 * recorded the owner's share of a loss rather than anything the owner
 * withdrew. That entry type was retired with the 50/50 allocation sweep
 * (20260817130000), so no row can carry it and the filter would exclude
 * nothing. It is removed rather than left as a harmless no-op, because a
 * predicate that cannot match reads to the next person as a rule still in
 * force. A loss now reaches equity only through the close, as net income,
 * which this statement already has its own line for.
 *
 * Anything excluded here is not discarded — it reappears in the line's
 * `otherMovements`, so the roll-forward still reaches the ledger's own
 * ending balance exactly.
 */
async function ownerMovement(
  deps: StatementDataDeps,
  accountId: string,
  period: StatementPeriod,
): Promise<{ credits: Prisma.Decimal; distributions: Prisma.Decimal }> {
  const [all, withdrawals] = await Promise.all([
    loadPeriodDebitCredit(deps, accountId, period),
    loadPeriodDebitCredit(deps, accountId, period, { isClosing: false }),
  ]);
  return { credits: all.credit, distributions: withdrawals.debit };
}

function fmt(value: Prisma.Decimal): string {
  return value.toFixed(2);
}

/** F-10 with this period's own figures substituted in, so the reader sees
 * the formula and its arithmetic in one sentence rather than being asked
 * to map one onto the other. */
function formulaSentence(
  beginning: Prisma.Decimal,
  netIncome: Prisma.Decimal,
  distributions: Prisma.Decimal,
  otherMovements: Prisma.Decimal,
  ending: Prisma.Decimal,
): string {
  const base =
    `Beginning retained earnings ${fmt(beginning)} + net income ${fmt(netIncome)} ` +
    `− distributions ${fmt(distributions)} = ending retained earnings ${fmt(ending)}.`;
  if (otherMovements.isZero()) return base;
  return (
    `Beginning retained earnings ${fmt(beginning)} + net income ${fmt(netIncome)} ` +
    `− distributions ${fmt(distributions)} + other movements ${fmt(otherMovements)} ` +
    `= ending retained earnings ${fmt(ending)}. The ${fmt(otherMovements)} of other ` +
    'movements was posted straight to retained earnings rather than being earned or ' +
    'distributed — most often a formal equity adjustment. It is shown on its own line ' +
    'because folding it into either of the other two would make that line untrue.'
  );
}
