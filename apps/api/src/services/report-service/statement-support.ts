import { Prisma, type AccountRole, type AccountType } from '@prisma/client';
import { ValidationError } from '../../errors/AppError.js';
import { basisNoteFor } from './basis/cash-basis-lens.js';
import type {
  LoanSplitProvider,
  ReportBasis,
  StatementFigure,
  StatementHeader,
  StatementKind,
  StatementTieOut,
  TrialBalanceLimitations,
} from './types.js';

/**
 * The pure, I/O-free half of the financial statements (M16). Everything
 * here is a function of its arguments alone — no repository, no clock
 * except the one passed in — so the arithmetic that decides whether a
 * Balance Sheet balances can be reasoned about, and tested, without a
 * database.
 *
 * The statement BUILDERS (balance-sheet.ts, income-statement.ts,
 * retained-earnings.ts, trial-balance.ts) do the fetching and the
 * classifying; this module holds what they share.
 */

/** ASSET and EXPENSE accounts are debit-normal; everything else is
 * credit-normal — the same standard convention Balance Engine states in
 * its own file comment, and which `getTrialBalance` has always applied
 * inline here. Named once now that four statements need it, rather than
 * four times. Deliberately NOT imported from Balance Engine: this is a
 * PRESENTATION decision (which column, which section, which sign a line
 * is shown in), applied to balances Balance Engine has already computed.
 * Balance Engine remains the only thing that computes a balance. */
export function isDebitNormal(type: AccountType): boolean {
  return type === 'ASSET' || type === 'EXPENSE';
}

/**
 * Roles whose accounts are contra by nature — they are EXPECTED to sit on
 * the opposite side from their type's normal balance, so a trial balance
 * must not flag them as abnormal (FR-62) and an income statement must
 * present them as deductions rather than as revenue.
 *
 * Expressed as ROLES, never as codes (R-11): `4910 Sales Returns` is
 * `SALES_RETURNS` in this chart and may be renumbered tomorrow. The
 * `Account.isContra` column covers accounts a user marks by hand; this set
 * covers the ones the engine itself knows the meaning of. Both are
 * honoured — see `isExpectedContra`.
 */
export const CONTRA_ROLES: ReadonlySet<AccountRole> = new Set<AccountRole>([
  'SALES_RETURNS',
  'SALES_DISCOUNTS',
  'ACCUMULATED_DEPRECIATION',
  'ACCUMULATED_AMORTIZATION',
  'PURCHASE_RETURNS',
  'PURCHASE_DISCOUNTS',
]);

/**
 * Cost-of-sales roles (AC-133/134, FR-152). Nothing binds any of them in
 * this build — there is no inventory engine, so nothing can post to one —
 * which is exactly why COGS is resolved by ROLE rather than assumed to be
 * zero: the day a cost-of-sales account is bound and posted to, this
 * report starts reporting it with no code change. Until then the total is
 * genuinely zero and the report says why (see COGS_NOTE_NO_COST_OF_SALES).
 */
export const COST_OF_SALES_ROLES: ReadonlySet<AccountRole> = new Set<AccountRole>([
  'COST_OF_GOODS_SOLD',
  'PURCHASES',
  'PURCHASE_RETURNS',
  'PURCHASE_DISCOUNTS',
  'FREIGHT_IN',
  'INVENTORY_SHRINKAGE',
]);

/** The money-location GL roles (AC-150, INV-10). Cash on the Balance Sheet
 * is the sum of these accounts' balances, and it must equal the sum of the
 * money locations themselves. */
export const CASH_ROLES: ReadonlySet<AccountRole> = new Set<AccountRole>([
  'CASH',
  'BANK',
  'MOBILE_WALLET',
]);

/** An account that is meant to carry the opposite of its type's normal
 * balance — either because a user marked it so (AC-030) or because its
 * semantic role says so. */
export function isExpectedContra(account: {
  isContra: boolean;
  systemRole: AccountRole | null;
}): boolean {
  return account.isContra || (account.systemRole !== null && CONTRA_ROLES.has(account.systemRole));
}

// ── Figures ──────────────────────────────────────────────────────────────

export const ZERO = new Prisma.Decimal(0);

/** `comparativeAmount` is null — never zero — when no comparative period or
 * date was requested. Zero would read as "unchanged", a far stronger claim
 * than "not asked for". */
export function figureOf(
  amount: Prisma.Decimal,
  comparativeAmount: Prisma.Decimal | null,
): StatementFigure {
  return {
    amount,
    comparativeAmount,
    variance: comparativeAmount === null ? null : amount.minus(comparativeAmount),
  };
}

export function zeroFigure(hasComparative: boolean): StatementFigure {
  return figureOf(ZERO, hasComparative ? ZERO : null);
}

export function addFigures(a: StatementFigure, b: StatementFigure): StatementFigure {
  const comparative =
    a.comparativeAmount === null || b.comparativeAmount === null
      ? null
      : a.comparativeAmount.plus(b.comparativeAmount);
  return figureOf(a.amount.plus(b.amount), comparative);
}

export function subtractFigures(a: StatementFigure, b: StatementFigure): StatementFigure {
  return addFigures(a, negateFigure(b));
}

export function negateFigure(a: StatementFigure): StatementFigure {
  return figureOf(a.amount.negated(), a.comparativeAmount?.negated() ?? null);
}

export function sumFigures(figures: StatementFigure[], hasComparative: boolean): StatementFigure {
  return figures.reduce<StatementFigure>(addFigures, zeroFigure(hasComparative));
}

// ── Dates ────────────────────────────────────────────────────────────────

/**
 * The instant immediately before `date` — used for an opening balance,
 * which is the position at the END of the day BEFORE the period starts.
 *
 * One millisecond, not one day: `asOf` filters `entryDate <= asOf`, and
 * `entryDate` is a DATE column that always lands at midnight UTC. Stepping
 * back a whole day would silently drop entries dated the day before the
 * period, which is the classic off-by-one that makes an opening balance
 * disagree with the prior period's closing balance by exactly one day of
 * postings.
 */
export function instantBefore(date: Date): Date {
  return new Date(date.getTime() - 1);
}

// ── Headers ──────────────────────────────────────────────────────────────

export const ACCRUAL_BASIS: ReportBasis = 'ACCRUAL';
export const CASH_BASIS: ReportBasis = 'CASH';

export { ACCRUAL_BASIS_NOTE, CASH_BASIS_NOTE } from './basis/cash-basis-lens.js';

/**
 * TR-RPT-03 / INV-18 — every report states its basis, and states the one it
 * ACTUALLY APPLIED.
 *
 * `basis` is REQUIRED, and that is the whole enforcement mechanism. It used
 * to be a hardcoded `ACCRUAL_BASIS` constant inside this function, with no
 * parameter at all: honest at the time (nothing produced a cash-basis view,
 * so nothing was allowed to claim one) and structurally unable to stay
 * honest the moment one existed. A statement builder that forgets to say
 * which basis it applied now fails to compile, rather than stamping whatever
 * this file last defaulted to.
 *
 * The NOTE is derived from the basis here rather than passed in alongside
 * it, for the same reason: two arguments could disagree, and a report
 * carrying `basis: CASH` above a paragraph explaining the accrual basis is a
 * worse lie than either one alone.
 */
export interface StatementHeaderInput {
  statement: StatementKind;
  title: string;
  basis: ReportBasis;
  asOf?: Date;
  comparativeAsOf?: Date;
  periodStart?: Date;
  periodEnd?: Date;
  comparativePeriodStart?: Date;
  comparativePeriodEnd?: Date;
  generatedAt: Date;
}

export function makeHeader(input: StatementHeaderInput): StatementHeader {
  return {
    statement: input.statement,
    title: input.title,
    basis: input.basis,
    basisNote: basisNoteFor(input.basis),
    asOf: input.asOf ?? null,
    comparativeAsOf: input.comparativeAsOf ?? null,
    periodStart: input.periodStart ?? null,
    periodEnd: input.periodEnd ?? null,
    comparativePeriodStart: input.comparativePeriodStart ?? null,
    comparativePeriodEnd: input.comparativePeriodEnd ?? null,
    generatedAt: input.generatedAt,
  };
}

/**
 * A statement this build cannot produce on a cash basis refuses, by name and
 * with the reason.
 *
 * The alternative — accepting `basis=CASH` and returning accrual figures
 * under a `CASH` stamp — is the exact failure this module's original comment
 * was written to prevent, and it is worse than refusing: a Balance Sheet
 * labelled "cash basis" that still carries Accounts Receivable is not a
 * near-miss, it is a claim about the business that is false. TR-RPT-03
 * defines the cash-basis filter for REVENUE and EXPENSE and says nothing
 * about derecognising receivables, payables, prepayments and accruals from a
 * statement of position, so there is no defined transformation to apply.
 */
export function refuseCashBasis(statement: string): never {
  throw new ValidationError(
    `A ${statement} on a cash basis is not something this system can produce, so it will not ` +
      'pretend to. Switching the basis changes which income and costs count as belonging to a ' +
      'period, which is a question the Income Statement answers. What a business owns and owes ' +
      'on a given day is the same fact either way, and a version of this page with the money ' +
      'owed to you left out would be a different report that nobody has specified. Use the ' +
      'Income Statement, or the comparison of the two bases, for the basis question.',
    { rule: 'TR-RPT-03' },
  );
}

// ── Tie-outs ─────────────────────────────────────────────────────────────

/**
 * A two-sided equality the statement asserts about itself, with the verdict
 * spelled out. §16.6's requirement is that the statement STATES the outcome
 * — "the footer asserts it explicitly rather than leaving the reader to add
 * up" — so the sentence is produced here, by the backend, and shipped
 * verbatim (A6). Nothing downstream re-decides whether the books balance.
 */
export function tieOut(params: {
  label: string;
  left: Prisma.Decimal;
  leftLabel: string;
  right: Prisma.Decimal;
  rightLabel: string;
  agreesVerdict: string;
  disagreesVerdict: (difference: string) => string;
}): StatementTieOut {
  const difference = params.left.minus(params.right);
  const agrees = difference.isZero();
  return {
    label: params.label,
    left: params.left,
    leftLabel: params.leftLabel,
    right: params.right,
    rightLabel: params.rightLabel,
    difference,
    agrees,
    verdict: agrees ? params.agreesVerdict : params.disagreesVerdict(difference.toFixed(2)),
  };
}

// ── FR-62: what an abnormal balance usually means ────────────────────────

/**
 * FR-62 requires the flag to come with an explanation of what an abnormal
 * balance IN THAT ACCOUNT TYPE usually means. A bare "abnormal" badge tells
 * a founder that something is odd and nothing about what to look for, which
 * is the difference between a report that teaches and one that alarms.
 *
 * Every sentence names the ordinary innocent causes as well as the
 * mistakes, because most abnormal balances are the former.
 */
const ABNORMAL_EXPLANATIONS: Record<AccountType, string> = {
  ASSET:
    'An asset account normally holds a debit balance. A credit balance means more has gone ' +
    'out of it than ever went in — most often an overdrawn bank or wallet, a refund recorded ' +
    'without the sale it refunds, or a payment entered twice.',
  LIABILITY:
    'A liability account normally holds a credit balance. A debit balance means more has been ' +
    'paid than was owed — most often a supplier overpayment or an advance, or a payment ' +
    'recorded against a bill that was never entered.',
  EQUITY:
    'An equity account normally holds a credit balance. A debit balance means the owners have ' +
    'taken out more than they have put in plus their share of profit to date — a real ' +
    'position, but one worth confirming was intended.',
  REVENUE:
    'A revenue account normally holds a credit balance. A debit balance means the refunds, ' +
    'returns and discounts recorded against it exceed the income recorded in it for the ' +
    'period. On a non-operating account such as a gain on disposal, it means the account is ' +
    'carrying a net loss for the period instead.',
  EXPENSE:
    'An expense account normally holds a debit balance. A credit balance means a refund, a ' +
    'rebate or a reversal exceeded the costs recorded in it — worth confirming the reversal ' +
    'was meant to be this large.',
};

export function abnormalExplanationFor(type: AccountType): string {
  return ABNORMAL_EXPLANATIONS[type];
}

// ── FR-63 / AC-078: what a trial balance cannot catch ────────────────────

/**
 * A required honesty feature, not a nicety (FR-63). A balanced trial
 * balance is routinely read as "the books are correct", and it is not that
 * — it is one arithmetic check that three of the most common bookkeeping
 * mistakes pass cleanly. The report says so itself, in the same words every
 * time, rather than depending on the reader already knowing.
 */
export const TRIAL_BALANCE_LIMITATIONS: TrialBalanceLimitations = {
  summary:
    'A trial balance proves one thing only: that total debits equal total credits. A balanced ' +
    'trial balance is not evidence that the books are correct. Three of the most common ' +
    'bookkeeping mistakes pass this check cleanly, and none of them are visible anywhere on ' +
    'this report.',
  cannotCatch: [
    {
      mistake: 'An entry posted to the wrong account.',
      whyItStillBalances:
        'The debit and the credit are still equal — they are simply in the wrong places. The ' +
        'totals agree exactly as they would have if the entry had been right.',
    },
    {
      mistake: 'A transaction left out of the books entirely.',
      whyItStillBalances:
        'Nothing was recorded at all, so there is no one-sided entry to throw anything off. A ' +
        'trial balance cannot miss what was never written down.',
    },
    {
      mistake: 'The same transaction recorded twice.',
      whyItStillBalances:
        'Each copy balances on its own, so two copies still balance. Both totals are simply ' +
        'too large by the same amount.',
    },
  ],
  whatCatchesThem:
    'Finding these needs checks a trial balance cannot perform: the Verification Report, ' +
    "which re-derives the ledger's invariants independently; reconciliation against an " +
    'outside bank or wallet statement; and reading the entries themselves back against the ' +
    'receipts, invoices and bills they came from.',
};

// ── FR-151: the loan split, when the register cannot answer ──────────────

/**
 * The default `LoanSplitProvider`: it answers "I cannot tell you", every
 * time, and that is the correct behaviour until the loan register is wired
 * in. It is deliberately NOT a provider that returns a zero current
 * portion — that would be indistinguishable from a real loan with nothing
 * due in the next twelve months, and would let the Balance Sheet present
 * an unsplit loan as if it had been split. FR-151 exists to prevent exactly
 * that misstatement.
 */
export const unavailableLoanSplitProvider: LoanSplitProvider = {
  async getLoanSplit(): Promise<null> {
    return null;
  },
};

export const LOAN_SPLIT_UNAVAILABLE_NOTE =
  'The loan register could not supply a current-vs-long-term split for this date, so the ' +
  'entire loan balance is shown as long-term. This is a presentation limit, not a statement ' +
  'about the loans: if any principal falls due within the next twelve months, current ' +
  'liabilities below are understated and the current ratio computed from them is overstated. ' +
  'Treat the split as unknown rather than as zero.';

export const LOAN_SPLIT_NOT_APPLICABLE_NOTE =
  'No loan or note payable balance at this date, so there is nothing to split between current ' +
  'and long-term.';

export const LOAN_SPLIT_AVAILABLE_NOTE =
  'Principal falling due within twelve months of this date is shown under current ' +
  'liabilities; the remainder is long-term (AC-154).';

export const COGS_NOTE_NO_COST_OF_SALES =
  'No cost of goods sold — this business sells services, not goods, so there is no cost of ' +
  'sales to deduct and gross profit equals net sales. Nothing has been omitted: a cost-of-' +
  'sales section would be empty, and an empty section reads as missing data rather than as ' +
  'the absence of a cost.';

export const COGS_NOTE_WITH_COST_OF_SALES =
  'Cost of goods sold is the direct cost of what was sold in this period. Gross profit is ' +
  'what survives it, before any operating expense.';

export const INCOME_TAX_NOTE_NO_TAX_MODULE =
  'Income tax expense has its own line whether or not a tax module is enabled (RS-12). No tax ' +
  'module is enabled, so the amount is zero: the core provides the line, only a tax module ' +
  'ever computes the figure. A zero here means "not calculated", not "no tax is owed".';

export const NET_SALES_NOTE =
  'Net sales is gross sales less returns and less discounts. Every margin on this statement ' +
  'is computed on net sales, never on gross sales (AC-172) — a discount given is revenue ' +
  'never earned, and counting it would flatter the margin.';

export const RETAINED_EARNINGS_NOTES: readonly string[] = [
  'Distributions to owners are not an expense. They are a share of profit being handed out, ' +
    'so they never appear on the Income Statement — which is why they are subtracted here ' +
    'instead, after net income has already been determined.',
  'Retained earnings is not cash. It is the profit that has been kept in the business rather ' +
    'than paid out, and by now most of it is usually sitting in equipment, receivables or ' +
    'work already done. A large retained-earnings figure says nothing about what is in the ' +
    'bank.',
];
