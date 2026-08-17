import { Prisma, type Account, type AccountRole } from '@prisma/client';
import type { AccountFigure } from '../statement-data.js';
import { CASH_ROLES, addFigures, figureOf, isDebitNormal } from '../statement-support.js';
import {
  FINANCING_TITLE,
  INDIRECT_PRESENTATION_NOTE,
  INDIRECT_RESIDUAL_NOTE,
  INVESTING_TITLE,
  NON_CASH_ADJUSTMENTS_TITLE,
  NO_UNCLASSIFIED_MOVEMENT_NOTE,
  RECLASSIFIED_TITLE,
  UNCLASSIFIED_TITLE,
  WORKING_CAPITAL_TITLE,
} from './notes.js';
import {
  ZERO,
  addAll,
  addAmount,
  sectionOf,
  totalOf,
  type AmountsByKey,
  type LineIdentity,
} from './sections.js';
import type { CashFlowActivity, IndirectCashFlow } from './types.js';

/**
 * The INDIRECT presentation (FR-154, TRD §5.8).
 *
 * ── The traversal, and why it shares nothing with the direct one ───────
 *
 * ACCOUNT MOVEMENTS, and only account movements. It is a pure function of
 * the `AccountFigure[]` that `loadAccountMovements` produces from Balance
 * Engine — the same primitive the Income Statement reads — and it never
 * opens a journal line, never groups an entry, and never sees the direct
 * presentation's answer. The direct presentation does the exact opposite:
 * journal lines, grouped into entries, never a balance.
 *
 * That is the whole point. TR-RPT-01 requires the two to produce an
 * identical net change in cash, and the requirement means nothing unless
 * the two derivations could in principle disagree.
 *
 * ── Why they cannot in fact disagree on the total ──────────────────────
 *
 * Every entry balances, so summing the debit-direction movement of every
 * account over the period gives zero. Take the cash accounts out of that
 * sum, write each remaining account's movement in the direction cash moves,
 * and it rearranges to exactly
 *
 *     change in cash = net income + Σ (cash effect of every other account)
 *
 * with no residual and nothing approximated. Every term below is one of
 * those, moved between sections but never created or dropped, which is why
 * `netChangeInCash` here equals the direct presentation's as a matter of
 * arithmetic rather than of luck.
 *
 * ── The double-count, in full ──────────────────────────────────────────
 *
 * Net income already contains every revenue and expense account, so an
 * "adjustment" is always a SUBTRACTION of something net income already
 * counted, never an independent addition:
 *
 *   - A non-cash charge (depreciation, carrying no `cashFlowClass` by
 *     deliberate design — see the backfill migration) is subtracted out of
 *     operating. Its own cash effect is negative, so subtracting it ADDS the
 *     charge back, which is the familiar line.
 *   - Income or a cost whose cash effect belongs under investing or
 *     financing (a gain on disposal) is subtracted out of operating and
 *     appears in that section instead, so it is counted once.
 *
 * The trap the schema comment warns about is one step past that. Add
 * depreciation back to operating AND report Accumulated Depreciation's
 * movement inside investing, and the same 5,000 is counted twice. Here the
 * add-back and the counterpart both land unclassified and CANCEL — which
 * is why an unclassified balance-sheet counterpart is not a gap in the
 * chart but the thing that makes the presentation add up. When a book
 * classifies one half and not the other, the leftover is reported on the
 * unclassified line rather than absorbed.
 */

/**
 * An account's period movement written in the direction CASH moves.
 *
 * `loadAccountMovements` returns each figure in the account's own
 * normal-balance direction. An asset growing is a debit-normal account
 * moving positive, and it consumed cash; a liability growing is a
 * credit-normal account moving positive, and it released cash. One sign
 * flip on the debit-normal half is the whole conversion.
 *
 * It works on the temporary accounts for free and for the same reason:
 * revenue is credit-normal, so its movement is already positive-is-cash-in,
 * and an expense is debit-normal, so its movement flips to negative. Summed
 * over both, that is net income.
 */
function cashEffectOf(account: Account, movement: Prisma.Decimal): Prisma.Decimal {
  return isDebitNormal(account.type) ? movement.negated() : movement;
}

function isCashAccount(account: Account): boolean {
  return account.systemRole !== null && CASH_ROLES.has(account.systemRole);
}

function isTemporary(account: Account): boolean {
  return account.type === 'REVENUE' || account.type === 'EXPENSE';
}

function activityOf(account: Account): CashFlowActivity {
  return account.cashFlowClass ?? 'UNCLASSIFIED';
}

/**
 * The balance-sheet counterparts of the non-cash charges, identified BY ROLE
 * (R-11) rather than by the absence of a classification.
 *
 * ── Why this cannot be left to `cashFlowClass` ─────────────────────────
 *
 * The indirect presentation adds a depreciation charge back to operating
 * because it moved no cash. Accumulated Depreciation is the OTHER HALF of
 * that same entry, and reporting its movement inside a section as well
 * counts the identical amount twice — the double-count the backfill
 * migration's comment on `6700 Depreciation` warns about, one step further
 * along than the comment follows it.
 *
 * That would be handled for free if the counterpart carried no
 * classification, and this engine was first written assuming it. It does
 * not: the seeded chart classifies `1550 Accumulated Depreciation` as
 * INVESTING, which is a defensible thing to call a fixed-asset contra
 * account and is emphatically NOT a defensible thing to put in the investing
 * section of a cash flow statement — depreciation buys nothing. A period
 * whose only entry was a depreciation charge would otherwise report money
 * flowing into investing and the same money flowing out of nowhere.
 *
 * So the pairing is stated here instead of depending on a classification
 * this file does not own. The account's own `cashFlowClass` still governs it
 * everywhere else in the product; what this says is narrower — that its
 * MOVEMENT is the non-cash charge already adjusted for above, and belongs
 * beside that adjustment rather than in a section.
 *
 * ── What this does not fix, stated rather than hidden ──────────────────
 *
 * An accumulated-depreciation account also absorbs the write-off when the
 * asset it depreciates is disposed of, and a period's NET movement cannot
 * tell that apart from the period's charge. In a period with both, the
 * indirect presentation's investing section is overstated by the charge and
 * its unclassified line understated by the same amount — the totals still
 * agree, and the direct presentation gets it right. That divergence is
 * reported, per section, in the statement's own comparison block; it is the
 * known limit of deriving an indirect statement from net movements, not a
 * defect this rule introduces.
 */
const NON_CASH_COUNTERPART_ROLES: ReadonlySet<AccountRole> = new Set<AccountRole>([
  'ACCUMULATED_DEPRECIATION',
  'ACCUMULATED_AMORTIZATION',
]);

function isNonCashCounterpart(account: Account): boolean {
  return account.systemRole !== null && NON_CASH_COUNTERPART_ROLES.has(account.systemRole);
}

interface Buckets {
  netIncome: Prisma.Decimal;
  /** −(cash effect) of every temporary account carrying no classification. */
  nonCashAdjustments: AmountsByKey;
  /** −(cash effect) of every temporary account classified INVESTING or
   * FINANCING. */
  reclassified: AmountsByKey;
  /** Cash effect of every non-cash balance-sheet account classified
   * OPERATING. */
  workingCapital: AmountsByKey;
  investing: AmountsByKey;
  financing: AmountsByKey;
  unclassified: AmountsByKey;
}

function emptyBuckets(): Buckets {
  return {
    netIncome: ZERO,
    nonCashAdjustments: new Map(),
    reclassified: new Map(),
    workingCapital: new Map(),
    investing: new Map(),
    financing: new Map(),
    unclassified: new Map(),
  };
}

/** One column — current period or comparative period. `column` picks which
 * half of each already-loaded `StatementFigure` to read, so both columns
 * come from ONE pass over the rows and cannot fall out of step. */
function collect(
  rows: AccountFigure[],
  identities: Map<string, LineIdentity>,
  column: 'CURRENT' | 'COMPARATIVE',
): Buckets {
  const buckets = emptyBuckets();

  for (const { account, figure } of rows) {
    // Cash accounts are the statement's SUBJECT, not one of its sections —
    // which is why the backfill migration left all three of them with no
    // `cashFlowClass` at all. Including one here would count the change in
    // cash as one of the things that caused the change in cash.
    if (isCashAccount(account)) continue;

    const movement = column === 'CURRENT' ? figure.amount : (figure.comparativeAmount ?? ZERO);
    const effect = cashEffectOf(account, movement);
    const activity = activityOf(account);

    identities.set(account.id, {
      accountId: account.id,
      accountCode: account.code,
      label: account.name,
    });

    if (isTemporary(account)) {
      buckets.netIncome = buckets.netIncome.plus(effect);
      if (activity === 'UNCLASSIFIED') {
        addAmount(buckets.nonCashAdjustments, account.id, effect.negated());
        addAmount(buckets.unclassified, account.id, effect);
      } else if (activity === 'INVESTING') {
        addAmount(buckets.reclassified, account.id, effect.negated());
        addAmount(buckets.investing, account.id, effect);
      } else if (activity === 'FINANCING') {
        addAmount(buckets.reclassified, account.id, effect.negated());
        addAmount(buckets.financing, account.id, effect);
      }
      // An OPERATING temporary account needs no adjustment at all: it is
      // already inside net income and already in the right section.
      continue;
    }

    // Held out of the sections whatever it is classified as — see
    // `NON_CASH_COUNTERPART_ROLES`. It sits beside the add-back it belongs
    // to, and the two cancel.
    if (isNonCashCounterpart(account)) {
      addAmount(buckets.unclassified, account.id, effect);
      continue;
    }

    switch (activity) {
      case 'OPERATING':
        addAmount(buckets.workingCapital, account.id, effect);
        break;
      case 'INVESTING':
        addAmount(buckets.investing, account.id, effect);
        break;
      case 'FINANCING':
        addAmount(buckets.financing, account.id, effect);
        break;
      default:
        addAmount(buckets.unclassified, account.id, effect);
        break;
    }
  }

  return buckets;
}

export function deriveIndirectCashFlow(
  rows: AccountFigure[],
  hasComparative: boolean,
): IndirectCashFlow {
  const identities = new Map<string, LineIdentity>();
  const current = collect(rows, identities, 'CURRENT');
  const comparative = hasComparative ? collect(rows, identities, 'COMPARATIVE') : null;

  const section = (
    activity: CashFlowActivity,
    title: string,
    pick: (buckets: Buckets) => AmountsByKey,
    note: string | null,
  ) =>
    sectionOf({
      activity,
      title,
      identities,
      current: pick(current),
      comparative: comparative ? pick(comparative) : null,
      note,
    });

  const netIncome = figureOf(current.netIncome, comparative ? comparative.netIncome : null);

  const nonCashAdjustments = section(
    'OPERATING',
    NON_CASH_ADJUSTMENTS_TITLE,
    (b) => b.nonCashAdjustments,
    null,
  );
  const reclassifiedItems = section('OPERATING', RECLASSIFIED_TITLE, (b) => b.reclassified, null);
  const workingCapitalChanges = section(
    'OPERATING',
    WORKING_CAPITAL_TITLE,
    (b) => b.workingCapital,
    null,
  );
  const investing = section('INVESTING', INVESTING_TITLE, (b) => b.investing, null);
  const financing = section('FINANCING', FINANCING_TITLE, (b) => b.financing, null);

  const nothingUnplaced =
    totalOf(current.unclassified).isZero() &&
    (comparative === null || totalOf(comparative.unclassified).isZero());
  const unclassified = section(
    'UNCLASSIFIED',
    UNCLASSIFIED_TITLE,
    (b) => b.unclassified,
    nothingUnplaced ? NO_UNCLASSIFIED_MOVEMENT_NOTE : INDIRECT_RESIDUAL_NOTE,
  );

  const operatingTotal = addAll(
    [netIncome, nonCashAdjustments.total, reclassifiedItems.total, workingCapitalChanges.total],
    hasComparative,
  );

  return {
    presentationNote: INDIRECT_PRESENTATION_NOTE,
    netIncome,
    nonCashAdjustments,
    reclassifiedItems,
    workingCapitalChanges,
    operatingTotal,
    investing,
    financing,
    unclassified,
    netChangeInCash: addFigures(
      addFigures(operatingTotal, investing.total),
      addFigures(financing.total, unclassified.total),
    ),
  };
}
