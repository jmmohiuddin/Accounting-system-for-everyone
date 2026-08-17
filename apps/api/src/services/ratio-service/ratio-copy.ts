import type { Prisma } from '@prisma/client';
import type { RatioCategory, RatioKey, RatioUnit } from './types.js';

/**
 * Every word the ratio screen says, in one place, written on the server.
 *
 * ── Why the prose is backend copy and not component copy ────────────────
 *
 * Rule A6: the client computes nothing. A reading is a computation — "1.85"
 * becomes "current assets cover what is owed within the year nearly twice
 * over" only by deciding what 1.85 means — and a limitation is the half of
 * the requirement that a layout pass is most likely to drop. Both ship from
 * here, alongside the figure, and arrive at the browser as text.
 *
 * ── V-01: this file is read in Simple mode ──────────────────────────────
 *
 * Every sentence below avoids all fourteen Tier 1 terms (Document 8 §13.3).
 * Two of them are close enough to bite:
 *
 *   "CREDIT sales."  AC-179's own formula names it, and the word is banned
 *   outright in Simple mode. It is not used here — and the substitution is
 *   not merely a rename, because this build genuinely cannot separate sales
 *   made on account from sales settled on the spot. Net sales stands in its
 *   place and RECEIVABLES_TURNOVER's limitation says so in plain words.
 *
 *   "ACCRUAL basis."  The basis note is written as what it means rather
 *   than as its name.
 *
 * Account numbers are never rendered either (DD-01): inputs are named by
 * what they are, not by the code of the account they came from.
 */

// ── The two "no value" phrases, which must never become one ──────────────

/**
 * Matches `NOT_MEANINGFUL` in `apps/web/src/lib/format-money.ts` exactly.
 * Duplicated deliberately rather than imported — the API does not depend on
 * the web app — and asserted equal by a test on each side.
 */
export const NOT_MEANINGFUL_LABEL = 'not meaningful';

/**
 * A DIFFERENT sentence from the one above, and the difference carries the
 * meaning: "not meaningful" says the answer cannot be worked out, and this
 * says the question does not apply to this business. See `types.ts` on why
 * collapsing them would mislead every service business that opens this
 * screen.
 */
export const NO_INVENTORY_LABEL = 'no inventory is tracked';

export const BASIS_NOTE =
  'These ratios count income and costs in the period the work happened, not the period the ' +
  'money moved, and they read the position of the business at the end of that same period. ' +
  'There is no money-movement version of this screen: what a business owns and owes on a day ' +
  'is the same fact either way, so there would be nothing to switch.';

export const REPORT_NOTES: readonly string[] = [
  'A ratio is a question, not a verdict. Nothing on this screen is coloured good or bad, ' +
    'because the same figure is healthy in one trade and alarming in another, and a colour ' +
    'would decide that for you.',
  'The two "days" figures below use 365 days, which is the standard formula. If the period ' +
    'you chose is shorter than a year, they answer "at this rate, how many days would that be ' +
    'over a full year" — not "how many days passed". Choose a full year for the figure most ' +
    'people mean.',
  'Every figure feeding a ratio is taken from the statement that owns it, unchanged. Nothing ' +
    'here adds up the books a second time, so a ratio can never disagree with the statement ' +
    'it came from.',
];

// ── Per-ratio static copy ────────────────────────────────────────────────

interface RatioCopy {
  name: string;
  plainName: string;
  category: RatioCategory;
  unit: RatioUnit;
  formula: string;
  /** How the denominator is named inside an "it could not be worked out"
   * sentence. Lower case; it is used mid-sentence. */
  denominatorLabel: string;
  /** The clause appended to a zero-denominator sentence, saying what a zero
   * there actually means for this business. Generic text here would be the
   * cheap version of FR-164 — technically compliant and useless. */
  zeroMeans: string;
  /** The same, for a negative denominator. Only the ratios that can have
   * one need real copy; the rest still get a sentence, because a negative
   * denominator anywhere is worth explaining rather than swallowing. */
  negativeMeans: string;
  limitation: string;
}

export const RATIO_COPY: Record<RatioKey, RatioCopy> = {
  CURRENT_RATIO: {
    name: 'Current Ratio',
    plainName: 'Can you cover the next twelve months?',
    category: 'LIQUIDITY',
    unit: 'RATIO',
    formula: 'What you own that turns into money within a year ÷ what you owe within a year',
    denominatorLabel: 'what you owe within the next twelve months',
    zeroMeans:
      'Nothing is owed within the next twelve months at this date, so there is nothing to ' +
      'divide by. That is not a warning — it means the business has no short-term obligations ' +
      'at all right now.',
    negativeMeans:
      'A negative figure here means suppliers and others have been paid more than was owed, ' +
      'so the amounts sit as money owed TO the business rather than by it. A ratio built on ' +
      'that would be arithmetic without a meaning.',
    limitation:
      'A high number is not automatically good. Money sitting idle in the bank, stock nobody ' +
      'is buying and invoices customers are not paying all push this figure up while the ' +
      'business gets weaker. It also says nothing about timing: a large amount due to you in ' +
      'eleven months does not help with a supplier due next week.',
  },

  QUICK_RATIO: {
    name: 'Quick Ratio',
    plainName: 'Could you cover it without selling stock?',
    category: 'LIQUIDITY',
    unit: 'RATIO',
    formula:
      'What you own that turns into money within a year, less stock and less amounts paid ' +
      'in advance ÷ what you owe within a year',
    denominatorLabel: 'what you owe within the next twelve months',
    zeroMeans:
      'Nothing is owed within the next twelve months at this date, so there is nothing to ' +
      'divide by.',
    negativeMeans:
      'A negative figure here means more has been paid out than was owed, which leaves no ' +
      'obligation for this ratio to measure against.',
    limitation:
      'This is the harsher twin of the ratio above, and the gap between the two is the point: ' +
      'a much lower figure here means the business is counting on sales continuing in order ' +
      'to pay what it owes. Rent and other amounts paid in advance are taken out as well as ' +
      'stock, because a prepaid rent cannot be handed to a supplier — which is a deliberate ' +
      'departure from the textbook version, whose example books carry no prepayments.',
  },

  RETURN_ON_ASSETS: {
    name: 'Return on Assets',
    plainName: 'What everything you own earned',
    category: 'PROFITABILITY',
    unit: 'PERCENT',
    formula: 'Profit for the period ÷ average of what you own at the start and at the end',
    denominatorLabel: 'the average of what you own across the period',
    zeroMeans:
      'The business owned nothing on average across this period, so there is nothing for the ' +
      'profit to be a return on.',
    negativeMeans:
      'The average of what the business owns came out below zero across this period, which ' +
      'normally means the books are mid-correction rather than that the business is in that ' +
      'state.',
    limitation:
      'This compares a whole period of profit against a position measured on two days, so a ' +
      'large purchase near the end of the period drags it down for a reason that has nothing ' +
      'to do with how the period went. It is also only comparable between businesses that ' +
      'own the same KIND of thing — a business that rents its premises will always look ' +
      'better here than an identical one that bought them.',
  },

  RETURN_ON_EQUITY: {
    name: 'Return on Equity',
    plainName: "What the owners' own money earned",
    category: 'PROFITABILITY',
    unit: 'PERCENT',
    formula: "Profit for the period ÷ average of the owners' share at the start and at the end",
    denominatorLabel: "the average of the owners' share across the period",
    zeroMeans:
      "The owners' share averaged exactly zero across this period — what the business owns " +
      'and what it owes cancelled out — so there is no owner stake for the profit to be a ' +
      'return on.',
    negativeMeans:
      "The owners' share is below zero: the business owes more than it owns, because losses " +
      'or amounts taken out have exceeded what was put in. Dividing by that produces a ' +
      'number that looks like an answer and points the wrong way — a LOSS over a negative ' +
      'share comes out positive and would read as a healthy return. No figure is shown ' +
      'rather than one that flatters exactly the situation it should be warning about.',
    limitation:
      'This figure rises when the owners put in less and borrow more, for the same profit. ' +
      'It is therefore partly a measure of how much has been borrowed, not only of how well ' +
      'the business trades — see the trade-off set out below. It also compares a period of ' +
      'profit against a position measured on two days.',
  },

  GROSS_PROFIT_MARGIN: {
    name: 'Gross Profit Margin',
    plainName: 'What survives the cost of what you sold',
    category: 'PROFITABILITY',
    unit: 'PERCENT',
    formula: 'Sales less what those sales cost you ÷ sales after returns and discounts given',
    denominatorLabel: 'sales after returns and discounts given',
    zeroMeans:
      'There were no sales in this period once returns and discounts were taken off, so there ' +
      'is nothing for a share of each sale to be a share OF. A zero here would say every taka ' +
      'of sales was eaten by cost, which is a claim about a period in which nothing was sold.',
    negativeMeans:
      'Returns and discounts given exceeded the sales made in this period, leaving sales ' +
      'below zero. A margin on that is not a margin.',
    limitation:
      'Comparable within a trade and meaningless across trades: a jeweller and a grocer have ' +
      'entirely different normal figures here, and neither is doing better than the other ' +
      'because of it. Watch it against your own past periods, not against somebody else. It ' +
      'is worked out on sales AFTER returns and discounts — a discount given is income that ' +
      'was never earned, and counting it would flatter this figure by exactly the discounts ' +
      'handed out.',
  },

  DEBT_RATIO: {
    name: 'Debt Ratio',
    plainName: 'How much of what you own is funded by what you owe',
    category: 'LEVERAGE',
    unit: 'RATIO',
    formula: 'Everything you owe ÷ everything you own',
    denominatorLabel: 'everything you own',
    zeroMeans:
      'The business owned nothing at this date, so there is nothing for the amounts owed to ' +
      'be a share of.',
    negativeMeans:
      'What the business owns came out below zero at this date, which normally means the ' +
      'books need looking at rather than that the position is real.',
    limitation:
      'What counts as a high figure depends entirely on the trade and on what the borrowing ' +
      'bought. It also treats every amount owed as equivalent, when a supplier due next month ' +
      'and a ten-year loan are very different obligations, and it values what you own at what ' +
      'was paid for it rather than at what it would fetch today.',
  },

  DEBT_TO_EQUITY: {
    name: 'Debt-to-Equity Ratio',
    plainName: "Borrowed money against the owners' money",
    category: 'LEVERAGE',
    unit: 'RATIO',
    formula: "Everything you owe ÷ the owners' share",
    denominatorLabel: "the owners' share",
    zeroMeans:
      "The owners' share is exactly zero at this date — what the business owns and what it " +
      'owes cancel out exactly — so there is nothing to compare the borrowing against.',
    negativeMeans:
      "The owners' share is below zero: the business owes more than it owns. Dividing by a " +
      'negative gives a NEGATIVE figure here, which would sit in the table looking like very ' +
      'low borrowing when the truth is the opposite. No figure is shown rather than one that ' +
      'reverses the reading.',
    limitation:
      'A higher figure is not simply worse. Borrowing raises what the owners earn on their ' +
      'own money and raises the risk at the same time, and which of those matters more ' +
      'depends on how steady the income is — the trade-off is set out in full below.',
  },

  INVENTORY_TURNOVER: {
    name: 'Inventory Turnover',
    plainName: 'How often your stock sells through',
    category: 'ACTIVITY',
    unit: 'TIMES',
    formula: 'What your sales cost you ÷ average stock held at the start and at the end',
    denominatorLabel: 'the average stock held across the period',
    zeroMeans: 'No stock was held at either end of this period, so there is nothing to turn over.',
    negativeMeans:
      'The stock figure came out below zero across this period, which means more has been ' +
      'taken out of stock than was ever recorded going in.',
    limitation:
      'A high figure can mean stock is selling well or that too little is kept and sales are ' +
      'being lost. It also averages two days, so a business with a strong season is measured ' +
      'against whichever two days the period happens to end on.',
  },

  INVENTORY_PERIOD: {
    name: 'Inventory Period',
    plainName: 'How long stock sits before it sells',
    category: 'ACTIVITY',
    unit: 'DAYS',
    formula: '365 ÷ how often your stock sells through',
    denominatorLabel: 'how often your stock sells through',
    zeroMeans:
      'Stock did not sell through at all in this period, so there is no rate to turn into a ' +
      'number of days.',
    negativeMeans:
      'The sell-through rate came out below zero, which cannot be turned into a number of days.',
    limitation:
      'This is the same fact as the figure above, said the other way round, so the two never ' +
      'disagree and neither is extra evidence for the other. It uses 365 days, so on a period ' +
      'shorter than a year it answers "at this rate, how many days over a full year" rather ' +
      'than counting the days that passed.',
  },

  RECEIVABLES_TURNOVER: {
    name: 'Receivables Turnover',
    plainName: 'How many times customers cleared what they owed',
    category: 'ACTIVITY',
    unit: 'TIMES',
    formula:
      'Sales after returns and discounts ÷ average owed by customers at the start and at the end',
    denominatorLabel: 'the average owed by customers across the period',
    zeroMeans:
      'Customers owed nothing at either end of this period, so there is nothing for the sales ' +
      'to have been collected against. For a business paid on the spot every time, that is ' +
      'simply what its books look like.',
    negativeMeans:
      'The amount owed by customers came out below zero across this period, which normally ' +
      'means money was received against invoices that were never recorded.',
    limitation:
      'The textbook version of this uses only the sales that were invoiced for later payment. ' +
      'This system cannot yet separate those from sales paid for on the spot, so ALL sales ' +
      'for the period are used. Where customers pay immediately, that makes this figure ' +
      'higher than the true one — treat its movement over time as the signal, not its level.',
  },

  AVERAGE_COLLECTION_PERIOD: {
    name: 'Average Collection Period',
    plainName: 'How long customers take to pay',
    category: 'ACTIVITY',
    unit: 'DAYS',
    formula: '365 ÷ how many times customers cleared what they owed',
    denominatorLabel: 'how many times customers cleared what they owed',
    zeroMeans:
      'Customers cleared nothing in this period, so there is no rate to turn into a number of ' +
      'days.',
    negativeMeans:
      'The collection rate came out below zero, which cannot be turned into a number of days.',
    limitation:
      'It carries the same substitution as the figure above — all sales are used, not only ' +
      'those invoiced for later payment — so where customers pay on the spot this shows fewer ' +
      'days than they really take. A steady rise is worth acting on even if the level is off: ' +
      'it usually means the business needs to revisit who it lets pay later. It uses 365 ' +
      'days, so a period shorter than a year is scaled to a full year rather than counted.',
  },
};

// ── The sentence a reader gets INSTEAD of a number ───────────────────────

export function zeroDenominatorSentence(key: RatioKey): string {
  const copy = RATIO_COPY[key];
  return (
    `This cannot be worked out for the period you chose, because ${copy.denominatorLabel} is ` +
    `zero and nothing can be divided by zero. ${copy.zeroMeans}`
  );
}

export function negativeDenominatorSentence(key: RatioKey, denominator: Prisma.Decimal): string {
  const copy = RATIO_COPY[key];
  return (
    `This is not shown, because ${copy.denominatorLabel} is below zero ` +
    `(${denominator.toFixed(2)}). Dividing by a negative produces a perfectly ordinary-looking ` +
    `number that means the opposite of what it appears to. ${copy.negativeMeans}`
  );
}

/**
 * FR-164's second case, and the reason it is a separate function rather
 * than a third branch of the one above: this sentence is not about a
 * division at all.
 */
export function noInventorySentence(key: RatioKey): string {
  const what =
    key === 'INVENTORY_TURNOVER'
      ? 'there is nothing to sell through and be replaced'
      : 'there is nothing to sit on a shelf waiting to be sold';
  return (
    `This business does not keep stock, so ${what}. Nothing has failed and no figure is ` +
    'missing: a business that sells its time rather than goods has no stock to hold, and this ' +
    'measure is about a kind of business it is not. Should stock ever be kept here, this ' +
    'figure will start reporting on its own with no further setup.'
  );
}

/**
 * The two "days" figures are worked out FROM the turnover above them, so
 * when the turnover has no value neither do they — and saying "the
 * denominator is zero" would be a different and untrue reason. This passes
 * the real one down instead.
 */
export function dependsOnSentence(upstreamName: string, upstreamSentence: string): string {
  return (
    `This is worked out from ${upstreamName} above, and that figure has no value for the ` +
    `period you chose — so this one cannot have one either. ${upstreamSentence}`
  );
}

// ── The reading, part 4 of the five (FR-162) ─────────────────────────────

/**
 * One sentence per ratio, chosen by the value. Deliberately NOT a verdict:
 * every band below describes what the number says about the business and
 * stops there. Constraint C-01 forbids colouring a figure by sign, and the
 * same reasoning applies to words — "healthy" and "poor" are a colour
 * spelled out.
 */
export function readingFor(key: RatioKey, value: Prisma.Decimal, display: string): string {
  switch (key) {
    case 'CURRENT_RATIO':
      if (value.lessThan(1)) {
        return (
          `What the business owns and expects to turn into money within a year covers ` +
          `${display} of every 1.00 it owes over the same stretch — less than all of it, so ` +
          'some of what falls due will have to come from trading that has not happened yet.'
        );
      }
      return (
        `What the business owns and expects to turn into money within a year covers what it ` +
        `owes over the same stretch ${display} times over.`
      );

    case 'QUICK_RATIO':
      if (value.lessThan(1)) {
        return (
          `Leaving out stock and amounts paid in advance, the business covers ${display} of ` +
          'every 1.00 due within the year — the rest depends on stock selling or on new ' +
          'trading.'
        );
      }
      return (
        `Even leaving out stock and amounts paid in advance, what falls due within the year ` +
        `is covered ${display} times over.`
      );

    case 'RETURN_ON_ASSETS':
      if (value.isNegative()) {
        return (
          `Everything the business owned lost ${display.replace('-', '')} of its value in ` +
          'profit terms over this period — the period ran at a loss.'
        );
      }
      return `Everything the business owned earned ${display} of its own value over this period.`;

    case 'RETURN_ON_EQUITY':
      if (value.isNegative()) {
        return (
          `The owners' stake shrank by ${display.replace('-', '')} of itself over this ` +
          'period, because the period ran at a loss.'
        );
      }
      return `The owners' own money earned ${display} of itself over this period.`;

    case 'GROSS_PROFIT_MARGIN':
      if (value.isNegative()) {
        return (
          `Every 100.00 of sales cost more than 100.00 to fulfil — ${display} — so the ` +
          'business lost money before a single running cost was counted.'
        );
      }
      return (
        `${display} of every sale survives the cost of what was sold, and that is what is ` +
        'left to cover every running cost before any profit.'
      );

    case 'DEBT_RATIO':
      return (
        `${display} of every 1.00 of what the business owns is funded by money it owes; the ` +
        'rest is the owners’.'
      );

    case 'DEBT_TO_EQUITY':
      return (
        `For every 1.00 the owners have in the business, ${display} is borrowed from ` +
        'somewhere else.'
      );

    case 'INVENTORY_TURNOVER':
      return `Stock sold through and was replaced ${display} times over this period.`;

    case 'INVENTORY_PERIOD':
      return `Stock sits for about ${display} before it sells, at this rate.`;

    case 'RECEIVABLES_TURNOVER':
      return `Customers cleared what they owed ${display} times over this period.`;

    case 'AVERAGE_COLLECTION_PERIOD':
      return `An invoice stays unpaid for about ${display}, at this rate.`;
  }
}

// ── FR-166 / AC-175: the leverage trade-off, both sides, always ──────────

export const LEVERAGE_HEADING = 'Borrowing: what it gives and what it costs';

export const LEVERAGE_UPSIDE =
  'Borrowing lets a business control more than the owners paid for. If what is bought earns ' +
  'more than the borrowing costs, the surplus belongs entirely to the owners — so the same ' +
  'profit, sitting on a smaller owner stake, is a larger return on what the owners actually ' +
  'put in. That is why two businesses trading identically can show very different returns to ' +
  'their owners, and the more borrowed one will usually show the higher figure.';

export const LEVERAGE_DOWNSIDE =
  'The same borrowing works in reverse and does not wait to be asked. Amounts owed fall due ' +
  'on their dates whether or not the month went well, and a loss lands on the owners’ ' +
  'stake alone — magnified by exactly the amount the good months were magnified by. A ' +
  'business with steady, predictable income can carry borrowing that would sink a business ' +
  'with lumpy income, and no ratio on this page can tell you which one you are.';

/** The worked version, on this business's own figures. Null when either
 * side of it cannot be computed — an invented illustration would be a
 * different business's trade-off presented as this one's. */
export function leverageWorked(
  debtRatioDisplay: string | null,
  returnOnAssetsDisplay: string | null,
  returnOnEquityDisplay: string | null,
): string | null {
  if (debtRatioDisplay === null || returnOnAssetsDisplay === null) return null;
  if (returnOnEquityDisplay === null) return null;
  return (
    `On your own figures: ${debtRatioDisplay} of every 1.00 the business owns is funded by ` +
    `borrowing. Everything the business owns earned ${returnOnAssetsDisplay} over this ` +
    `period, and the owners' own money earned ${returnOnEquityDisplay}. The gap between ` +
    'those two figures is what the borrowing did — it works in both directions, and the ' +
    'same gap would open downwards in a period that ran at a loss.'
  );
}
