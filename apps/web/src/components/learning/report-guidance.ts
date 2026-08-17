/**
 * "How to read this" (FR-185, Document 8 §14).
 *
 * §14 is specific about what makes this different from a definition: it
 * **states the action, not the meaning**. "If this number is rising while
 * sales are flat, your customers are paying more slowly" is worth reading;
 * "the receivables turnover measures the rate at which…" is worth nothing to
 * someone deciding what to do this afternoon.
 *
 * So every line below is shaped as either a condition and what it means for
 * the business, or an instruction. None of them defines a term — the term
 * tooltip and the glossary already do that, and repeating it here would give
 * the reader two things to read and no reason to prefer either.
 *
 * Original writing (FR-186), no Tier 1 vocabulary (V-01), §13.1 voice.
 */

export interface ReportGuidance {
  /** Stable report id, matching the route it appears on. */
  key: string;
  /** For the glossary's listing of every report's guidance. */
  reportName: string;
  /** Two to four lines. Each one starts from a condition or an instruction. */
  points: readonly string[];
}

export const REPORT_GUIDANCE: readonly ReportGuidance[] = [
  {
    key: 'trial-balance',
    reportName: 'Check everything adds up',
    points: [
      'If the two totals at the bottom are not identical, stop here and find the difference before you read anything else — every other report is built on this one.',
      'Look for a category holding an amount you were not expecting. That is almost always something filed into the wrong bucket, and it is far cheaper to move today than after the month is closed.',
      'Any balance sitting in "where the difference is parked" is an amount nobody has explained yet. Clear it before you close the month.',
    ],
  },
  {
    // Keyed to the Income Statement, which is the statement of record for
    // this question (AC-158). The key was `profit-and-loss`, for the Phase
    // 1A report since retired to a redirect; the copy needed no change,
    // because `reportName` was already "What you made" — the Income
    // Statement's own Simple-mode name.
    key: 'income-statement',
    reportName: 'What you made',
    points: [
      'Compare this period with the one before it rather than reading it alone. One period on its own cannot tell you whether anything is getting better or worse.',
      'If sales rose but what is left after cost did not, your prices have stopped covering what those sales cost you. Check your purchase prices before you go looking for more sales.',
      'If profit is up and your balance is not, the difference is usually sitting in money owed to you. Read this beside where your cash went before you commit to anything on the strength of it.',
    ],
  },
  {
    key: 'balance-sheet',
    reportName: 'What you own & owe',
    points: [
      'Start with what you owe within the year and compare it against what you own that turns into cash within the year. If the second is smaller, a squeeze is coming whatever the profit says.',
      'If money customers owe you keeps growing while sales stay flat, cash is going out faster than it comes back. Chase the oldest amounts before committing to anything on the strength of this.',
      'Read equipment at cost beside what has been written off against it. A business running on equipment that is almost entirely written off has a replacement bill coming that no report will warn you about.',
    ],
  },
  {
    key: 'cash-flow',
    reportName: 'Where your cash went',
    points: [
      'Read this beside what you made. A profitable period with money going out is the ordinary shape of a business that is growing; a loss-making period with money coming in usually means you are living off what customers already owed you. Both are worth knowing before you commit to anything.',
      'If money from running the business is negative two periods running, owners or lenders are funding the trading rather than the trading funding itself. Find which line is doing it before you plan the next quarter.',
      'Check the closing figure against the total across your bank, wallet and cash box. If those two differ, something has moved that nothing on this screen can see, and every figure above it is unsafe.',
      'Anything under money that moved for a reason nothing here explains is an amount still waiting to be filed. Sort it while you can still remember what it was.',
    ],
  },
  {
    key: 'retained-earnings',
    reportName: 'Profit kept in the business',
    points: [
      'If what the owners took out is larger than the profit for the period, the business shrank in a period that looked profitable. Compare those two lines before taking any more out.',
      'Check that the closing figure here matches the same figure on the report of what you own and owe. If they differ, something has moved that neither report can see, and every decision built on either is unsafe.',
      'Nothing kept in a period that made a profit means all of it went out to the owners. Find where it went before planning the next quarter.',
    ],
  },
  {
    key: 'vat-summary',
    reportName: 'VAT summary',
    points: [
      'Set aside the amount shown as owed as soon as you read it. You are holding it for someone else, and spending it is the most common way a profitable month turns into a bad quarter.',
      'Trace the total back to real invoices before you file. A figure you cannot account for costs far more to correct later than to check now.',
      'If the exempt total is growing, open those invoices and read the reason on each one. An exemption applied out of habit is the kind of thing that surfaces years later.',
    ],
  },
  {
    key: 'founder-equity',
    reportName: 'Your share',
    points: [
      'If your share is falling while the business is making money, you are taking out more than it earns. Compare the two columns before you take out any more.',
      'Read money you put in and money you took out separately from profit. Mixed together they can make a good month look like a bad one.',
    ],
  },
  {
    key: 'reconciliation',
    reportName: 'Bank matching',
    points: [
      'Work the unmatched list from the oldest item down. The longer a difference sits there, the less anyone remembers about what it was.',
      "If your own balance is higher than the bank's, the usual cause is money recorded as received that never actually arrived. Check those first, because they are the ones that mislead you about what you can spend.",
      'Finish with both closing figures identical. A half-finished match is worse than none, because it looks finished.',
    ],
  },
  {
    key: 'money-owed-to-you',
    reportName: 'Money owed to you',
    points: [
      'Read the oldest column first. If it is growing while your sales are flat, your customers are paying you more slowly, and your cash will tighten before your profit shows any sign of it.',
      'Chase by size within the oldest column, not by whoever you spoke to most recently. One large old amount is worth more attention than six small fresh ones.',
      'If one customer holds most of the total, that is a concentration risk, not just a slow payer. Decide now what you will do if they stop paying.',
    ],
  },
  {
    key: 'money-you-owe',
    reportName: 'Money you owe',
    points: [
      'Compare what falls due in the next two weeks against what you have on hand. That comparison, not the total at the bottom, is what tells you whether to move a payment.',
      'If the total is falling while your money on hand is also falling, you are paying faster than you are being paid. Slow one down or chase the other up.',
    ],
  },
  {
    key: 'budgets',
    reportName: 'Budgets',
    points: [
      'Act on the categories already over, not on the total. A total comfortably under budget can hide one category running away from you.',
      'If a category goes over every month, the budget is wrong, not the spending. Fix the figure so the report keeps meaning something.',
    ],
  },
] as const;

const BY_KEY = new Map(REPORT_GUIDANCE.map((guidance) => [guidance.key, guidance]));

export function reportGuidance(key: string): ReportGuidance | undefined {
  return BY_KEY.get(key);
}
