import type { Account } from '@prisma/client';
import { ValidationError } from '../../errors/AppError.js';
import { applyRollup } from './account-rollup.js';
import {
  loadAccountBalances,
  retainedEarningsBlockOf,
  type AccountFigure,
  type StatementDataDeps,
} from './statement-data.js';
import {
  CASH_ROLES,
  LOAN_SPLIT_AVAILABLE_NOTE,
  LOAN_SPLIT_NOT_APPLICABLE_NOTE,
  LOAN_SPLIT_UNAVAILABLE_NOTE,
  addFigures,
  figureOf,
  isDebitNormal,
  makeHeader,
  negateFigure,
  refuseCashBasis,
  subtractFigures,
  sumFigures,
  tieOut,
  zeroFigure,
} from './statement-support.js';
import type {
  BalanceSheetContraLine,
  BalanceSheetPlacement,
  BalanceSheetInput,
  BalanceSheetLine,
  BalanceSheetReport,
  BalanceSheetSection,
  LoanClassification,
  LoanSplitProvider,
  StatementFigure,
} from './types.js';

/**
 * Balance Sheet (FR-150, FR-151, AC-148…AC-156, INV-02, INV-10).
 *
 * A formal presentation of the accounting equation at a single point in
 * time (AC-148), and the statement that did not exist at all before this
 * (AUD-20).
 *
 * ── Why the equation holds, and why that is not a coincidence ───────────
 *
 * Every posted entry balances (BR-01, Trigger 1), so across the whole
 * ledger total debits equal total credits. Written in each account type's
 * own normal direction, that identity rearranges to exactly:
 *
 *     Assets = Liabilities + Equity + Revenue − Expenses + Other
 *
 * The last three terms are the TEMPORARY accounts. No close engine has run
 * in this build, so their balances are real and sitting there — which is
 * why this statement carries an explicit "earnings not yet closed to
 * equity" line inside the equity section. Leaving it out would not make
 * the Balance Sheet cleaner; it would make it not balance, by precisely
 * the profit earned to date. The line is derived, labelled as derived, and
 * disappears on its own once a period close moves those balances into
 * retained earnings for real.
 *
 * The footer then ASSERTS the equality (`equation`) rather than laying two
 * totals out and hoping — §16.6's requirement in as many words.
 */
export async function buildBalanceSheet(
  deps: StatementDataDeps,
  loanSplitProvider: LoanSplitProvider,
  input: BalanceSheetInput,
  generatedAt: Date,
): Promise<BalanceSheetReport> {
  if (input.basis === 'CASH') refuseCashBasis('Balance Sheet');
  const { asOf, comparativeAsOf } = input;
  if (comparativeAsOf && comparativeAsOf.getTime() === asOf.getTime()) {
    throw new ValidationError(
      'Pick a different date to compare against. Comparing a date with itself shows nothing ' +
        'but zeroes.',
    );
  }

  const hasComparative = comparativeAsOf !== undefined;
  const rows = await loadAccountBalances(deps, asOf, comparativeAsOf);
  const byId = new Map(rows.map((row) => [row.account.id, row]));

  // ── Contra netting (AC-030) ───────────────────────────────────────────
  // Accumulated Depreciation is the archetype: an ASSET-typed account
  // deliberately carrying a credit balance, which belongs UNDER the asset
  // it depreciates rather than beside it. Because it shares its
  // companion's type, its normal-direction balance is already negative and
  // netting is a plain addition — no sign flip to get backwards.
  //
  // A contra whose companion is missing from the chart is NOT dropped: it
  // stands as its own line. Silently discarding a balance would unbalance
  // the statement, and a Balance Sheet that fails its own equation because
  // of a dangling foreign key is far worse than one with an oddly named
  // line on it.
  const contrasByCompanion = new Map<string, BalanceSheetContraLine[]>();
  const consumedContraIds = new Set<string>();
  for (const row of rows) {
    const companionId = row.account.contraOfAccountId;
    if (!companionId) continue;
    const companion = byId.get(companionId);
    if (!companion) continue;

    const sameDirection = isDebitNormal(row.account.type) === isDebitNormal(companion.account.type);
    const list = contrasByCompanion.get(companionId) ?? [];
    list.push({
      accountId: row.account.id,
      accountCode: row.account.code,
      accountName: row.account.name,
      figure: sameDirection ? row.figure : negateFigure(row.figure),
    });
    contrasByCompanion.set(companionId, list);
    consumedContraIds.add(row.account.id);
  }

  // ── Sectioning ────────────────────────────────────────────────────────
  const currentAssetLines: BalanceSheetLine[] = [];
  const nonCurrentAssetLines: BalanceSheetLine[] = [];
  const currentLiabilityLines: BalanceSheetLine[] = [];
  const longTermLiabilityLines: BalanceSheetLine[] = [];
  const equityLines: BalanceSheetLine[] = [];

  const loanRows: AccountFigure[] = [];
  let unclosedEarnings = zeroFigure(hasComparative);
  let incomeSummary = zeroFigure(hasComparative);
  let cash = zeroFigure(hasComparative);

  for (const row of rows) {
    const { account, figure } = row;

    if (consumedContraIds.has(account.id)) continue;

    if (account.systemRole !== null && CASH_ROLES.has(account.systemRole)) {
      cash = addFigures(cash, figure);
    }

    // The close's own clearing account gets its own line, and it is
    // identified BY ROLE, ahead of the type switch (R-11, TR-COA-01).
    //
    // Ahead of it, rather than inside whichever branch its type lands in,
    // because its type has now changed once: it was the retired `OTHER` and
    // is EQUITY today (TRD §4.3). Handled inside a type branch, that move
    // silently folded it into ordinary equity and the "close in progress"
    // line below stopped rendering — the statement still balanced, so no
    // test failed, and the only thing lost was the ability to SEE a
    // clearing balance that had not cleared. A diagnostic that disappears
    // without failing anything is the worst kind to lose, and keying off
    // the role means no future retyping can take it away again.
    if (account.systemRole === 'INCOME_SUMMARY') {
      incomeSummary = addFigures(incomeSummary, figure);
      continue;
    }

    switch (account.type) {
      case 'ASSET': {
        const line = toLine(row, contrasByCompanion.get(account.id) ?? []);
        if (account.liquidityClass === 'CURRENT') {
          currentAssetLines.push(line);
        } else {
          // AC-151: "Non-current (long-term) asset — everything else, by
          // default." An unclassified account is placed here and SAYS it
          // was placed by default, so the reader can tell a deliberate
          // classification from an absent one.
          nonCurrentAssetLines.push({
            ...line,
            placement: account.liquidityClass === null ? 'DEFAULTED' : 'CLASSIFIED',
          });
        }
        break;
      }

      case 'LIABILITY': {
        // FR-151: the loan balance is placed by the loan register's split,
        // not by its own `liquidityClass`, so it is held back here and
        // dealt with below.
        if (account.systemRole === 'NOTES_PAYABLE') {
          loanRows.push(row);
          break;
        }
        const line = toLine(row, contrasByCompanion.get(account.id) ?? []);
        if (account.liquidityClass === 'CURRENT') {
          currentLiabilityLines.push(line);
        } else {
          // AC-153: "Long-term liability — everything else."
          longTermLiabilityLines.push({
            ...line,
            placement: account.liquidityClass === null ? 'DEFAULTED' : 'CLASSIFIED',
          });
        }
        break;
      }

      case 'EQUITY':
        equityLines.push(toLine(row, contrasByCompanion.get(account.id) ?? []));
        break;

      // The temporary accounts. Their balances are earnings that have not
      // been closed into equity yet; see this file's header for why they
      // must be on the statement rather than left off it.
      case 'REVENUE':
        unclosedEarnings = addFigures(unclosedEarnings, figure);
        break;

      case 'EXPENSE':
        unclosedEarnings = subtractFigures(unclosedEarnings, figure);
        break;
    }
  }

  // ── FR-151: the loan current-vs-long-term split ───────────────────────
  const loanTotal = sumFigures(
    loanRows.map((row) => row.figure),
    hasComparative,
  );
  const loans = await classifyLoans(loanSplitProvider, loanTotal, asOf, comparativeAsOf);
  const loanLabel = loanLineLabel(loanRows.map((row) => row.account));
  if (!isEmpty(loans.currentPortion)) {
    currentLiabilityLines.push(
      derivedLine(
        `${loanLabel} — current portion (due within twelve months)`,
        loans.currentPortion,
        'LOAN_SPLIT',
      ),
    );
  }
  if (!isEmpty(loans.longTermPortion)) {
    longTermLiabilityLines.push(
      derivedLine(`${loanLabel} — long-term portion`, loans.longTermPortion, 'LOAN_SPLIT'),
    );
  }

  // ── The derived equity lines ──────────────────────────────────────────
  if (!isEmpty(unclosedEarnings)) {
    equityLines.push(
      derivedLine('Earnings for the period not yet closed to equity', unclosedEarnings, 'DERIVED'),
    );
  }
  if (!isEmpty(incomeSummary)) {
    equityLines.push(derivedLine('Income Summary — close in progress', incomeSummary, 'DERIVED'));
  }

  // FR-11. One index for every section, built from the rows already
  // loaded — `AccountFigure.account` is the full record, so the hierarchy
  // costs no extra query.
  const accountsById = new Map(rows.map((row) => [row.account.id, row.account]));

  const currentAssets = section('Current Assets', currentAssetLines, accountsById, hasComparative);
  const nonCurrentAssets = section(
    'Non-current Assets',
    nonCurrentAssetLines,
    accountsById,
    hasComparative,
  );
  const currentLiabilities = section(
    'Current Liabilities',
    currentLiabilityLines,
    accountsById,
    hasComparative,
  );
  const longTermLiabilities = section(
    'Long-term Liabilities',
    longTermLiabilityLines,
    accountsById,
    hasComparative,
  );
  const equity = section("Owners' Equity", equityLines, accountsById, hasComparative);

  const totalAssets = addFigures(currentAssets.total, nonCurrentAssets.total);
  const totalLiabilities = addFigures(currentLiabilities.total, longTermLiabilities.total);
  const totalEquity = equity.total;
  const totalLiabilitiesAndEquity = addFigures(totalLiabilities, totalEquity);
  // The one definition of the retained-earnings block, shared with the
  // Statement of Retained Earnings so the two statements cannot drift
  // (AC-165). Computed over every row rather than accumulated in the loop
  // above precisely so there is nothing here to keep in step by hand.
  const retainedEarningsBlock = retainedEarningsBlockOf(rows, hasComparative);

  const moneyLocationTotal = await deps.balances.getTotalLiquidBalance(asOf);

  return {
    header: makeHeader({
      statement: 'BALANCE_SHEET',
      title: 'Balance Sheet',
      // Always ACCRUAL, and refused above rather than defaulted here. What a
      // business owns and owes on a given day is the same fact on either
      // basis; there is no filter to apply and nothing to stamp but the
      // truth.
      basis: 'ACCRUAL',
      asOf,
      comparativeAsOf,
      generatedAt,
    }),
    currentAssets,
    nonCurrentAssets,
    totalAssets,
    currentLiabilities,
    longTermLiabilities,
    totalLiabilities,
    loans,
    equity,
    retainedEarningsBlock,
    totalEquity,
    totalLiabilitiesAndEquity,
    equation: tieOut({
      label: 'Assets = Liabilities + Equity',
      left: totalAssets.amount,
      leftLabel: 'Total assets',
      right: totalLiabilitiesAndEquity.amount,
      rightLabel: 'Total liabilities and equity',
      agreesVerdict:
        `Balances. Total assets of ${totalAssets.amount.toFixed(2)} equal total liabilities ` +
        `and equity of ${totalLiabilitiesAndEquity.amount.toFixed(2)}. The accounting ` +
        'equation holds at this date.',
      disagreesVerdict: (difference) =>
        `DOES NOT BALANCE. Total assets of ${totalAssets.amount.toFixed(2)} differ from total ` +
        `liabilities and equity of ${totalLiabilitiesAndEquity.amount.toFixed(2)} by ` +
        `${difference}. Every posted entry balances by itself, so this can only mean the ` +
        'ledger was changed outside the application. Do not rely on any figure above until ' +
        'the Verification Report has been run.',
    }),
    cashTieOut: tieOut({
      label: 'Cash on the Balance Sheet = sum of money locations',
      left: cash.amount,
      leftLabel: 'Cash, bank and wallet accounts on this statement',
      right: moneyLocationTotal,
      rightLabel: 'Sum of every money location',
      agreesVerdict:
        `Agrees. The ${cash.amount.toFixed(2)} of cash shown above is the same money the ` +
        'money-location list adds up to, counted a second way.',
      disagreesVerdict: (difference) =>
        `DOES NOT AGREE. Cash on this statement is ${cash.amount.toFixed(2)} while the money ` +
        `locations add up to ${moneyLocationTotal.toFixed(2)}, a difference of ${difference}. ` +
        'That means a posting hit a cash GL account without naming the money location it ' +
        'moved, or named one without hitting the account.',
    }),
  };
}

// ── helpers ──────────────────────────────────────────────────────────────

function isEmpty(figure: StatementFigure): boolean {
  return figure.amount.isZero() && (figure.comparativeAmount?.isZero() ?? true);
}

function toLine(row: AccountFigure, contraLines: BalanceSheetContraLine[]): BalanceSheetLine {
  const gross = row.figure;
  const net = contraLines.reduce<StatementFigure>(
    (running, contra) => addFigures(running, contra.figure),
    gross,
  );
  return {
    accountId: row.account.id,
    accountCode: row.account.code,
    accountName: row.account.name,
    figure: net,
    grossFigure: gross,
    contraLines,
    placement: 'CLASSIFIED',
    // FR-11 placeholders. `applyRollup` replaces both once the section is
    // known — a line cannot know its own depth before it has been placed.
    depth: 0,
    rolledUpFigure: net,
  };
}

/** A line that is not an account: a portion of a balance placed by the loan
 * register, or a figure derived from several accounts at once. Both carry a
 * null `accountId`, which is how a reader (and a drill-through) can tell
 * them apart from a line that maps to one ledger account. */
function derivedLine(
  name: string,
  figure: StatementFigure,
  placement: BalanceSheetPlacement,
): BalanceSheetLine {
  return {
    accountId: null,
    accountCode: null,
    accountName: name,
    figure,
    grossFigure: figure,
    contraLines: [],
    placement,
    // A derived line has no account, so it can never have a parent or a
    // child. It is always a root, and its rollup is itself.
    depth: 0,
    rolledUpFigure: figure,
  };
}

/**
 * Zero-balance lines are dropped AFTER the section total is computed from
 * every line, so dropping one can never change a total. A chart of
 * accounts carries many accounts a given business never uses, and listing
 * them all at 0.00 buries the handful that matter.
 */
/**
 * One section, totalled and tidied.
 *
 * ── The order of these three steps is load-bearing ─────────────────────
 *
 * 1. **Total first**, from every line's own `figure`. Each account appears
 *    exactly once in `lines`, so this is the section's true total whether
 *    or not anything nests (FR-11's rollup is additive and never folds a
 *    child into its parent's `figure` — see `account-rollup.ts`).
 * 2. **Roll up**, which re-orders lines and stamps `depth` and
 *    `rolledUpFigure`. It cannot change the total; it does not touch
 *    `figure` at all.
 * 3. **Drop the empty lines** last, as this always did.
 *
 * A parent with no balance of its own but with children that do is kept:
 * dropping it would orphan its children under nothing and lose the
 * subtotal that is the entire point of the hierarchy.
 */
function section(
  title: string,
  lines: BalanceSheetLine[],
  accountsById: Map<string, Account>,
  hasComparative: boolean,
): BalanceSheetSection {
  const total = sumFigures(
    lines.map((line) => line.figure),
    hasComparative,
  );
  const rolled = applyRollup(lines, accountsById);
  return {
    title,
    lines: rolled.filter((line) => !isEmpty(line.figure) || !isEmpty(line.rolledUpFigure)),
    total,
  };
}

function loanLineLabel(accounts: Account[]): string {
  if (accounts.length === 1) return accounts[0]!.name;
  return 'Loans and notes payable';
}

/**
 * FR-151 / AC-154. The register decides the SPLIT; the ledger decides the
 * TOTAL. The long-term portion is therefore computed as the ledger balance
 * minus the register's current portion rather than taken from the register
 * directly — if the two ever disagreed, trusting the register for the
 * total would put a figure on the Balance Sheet that no account holds and
 * break the equation. The split is a presentation of a balance, never a
 * substitute for it.
 */
async function classifyLoans(
  provider: LoanSplitProvider,
  total: StatementFigure,
  asOf: Date,
  comparativeAsOf: Date | undefined,
): Promise<LoanClassification> {
  const hasComparative = total.comparativeAmount !== null;

  if (isEmpty(total)) {
    return {
      available: true,
      currentPortion: zeroFigure(hasComparative),
      longTermPortion: zeroFigure(hasComparative),
      total,
      note: LOAN_SPLIT_NOT_APPLICABLE_NOTE,
    };
  }

  const [split, comparativeSplit] = await Promise.all([
    provider.getLoanSplit(asOf),
    comparativeAsOf ? provider.getLoanSplit(comparativeAsOf) : Promise.resolve(null),
  ]);

  // Both columns must be splittable for the split to be presented. A
  // current column that is split beside a comparative column that is not
  // would produce a variance that is entirely an artefact of the register's
  // availability rather than of anything that happened to the loans.
  const available = split !== null && (!comparativeAsOf || comparativeSplit !== null);
  if (!available) {
    return {
      available: false,
      currentPortion: zeroFigure(hasComparative),
      longTermPortion: total,
      total,
      note: LOAN_SPLIT_UNAVAILABLE_NOTE,
    };
  }

  const currentPortion = figureOf(
    split.currentPortion,
    comparativeSplit ? comparativeSplit.currentPortion : null,
  );
  return {
    available: true,
    currentPortion,
    longTermPortion: subtractFigures(total, currentPortion),
    total,
    note: LOAN_SPLIT_AVAILABLE_NOTE,
  };
}
