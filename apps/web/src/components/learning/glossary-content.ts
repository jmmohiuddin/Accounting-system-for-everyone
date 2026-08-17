/**
 * The glossary — every explanation in the learning layer, in one place.
 *
 * ── Three rules govern every word below ────────────────────────────────
 *
 * **FR-186.** Every sentence here is written for this product. Nothing is
 * quoted, adapted or closely paraphrased from any textbook or other source.
 *
 * **V-01.** No Tier 1 term (debit, credit, journal, ledger, trial balance,
 * account code, posting, T-account, normal balance, contra, accrual,
 * double-entry) appears in any `explanation`, `simpleTerm`, first-run body or
 * report guidance line — not even inside a tooltip, which is exactly where
 * this rule is usually broken. The one field where those words are allowed is
 * `accountingTerm`, because that *names* the thing being defined rather than
 * using it, and `aliases`, which is search input and is never rendered.
 * `glossary-content.test.ts` enforces this, so a later edit cannot quietly
 * reintroduce one.
 *
 * **V-02.** `accountingTerm` is always present and always shown, in both
 * modes. A reader who never sees the real vocabulary can never learn it,
 * which is the opposite of what the product is for (G-05).
 *
 * ── Keys ───────────────────────────────────────────────────────────────
 *
 * `key` is the mode system's own `TermKey` wherever the concept is in the
 * §13.2 dictionary, so `<Term concept="grossProfit">`'s `data-term` and this
 * glossary line up without a translation table between them. Concepts the
 * dictionary does not carry (`runway`) keep a key of their own.
 *
 * The wording here is the *fallback*. When the mode system is wired in
 * (`LearningProvider`'s `wordingFor`), its dictionary wins — one source of
 * truth at runtime, and this file still stands alone in a test.
 *
 * §13.1 voice throughout: two sentences, short, specific, calm. No
 * exclamation marks, no congratulation, no "simply" and no "just". The reader
 * runs a business; they have only never been taught this vocabulary.
 */

/** Which of the reader's own figures a term can show. Every one of these is a
 * value the API computed and sent — this module picks a field, it never
 * derives a number (principle A6). */
export type FigureKey =
  | 'owed-to-you-total'
  | 'owed-to-you-overdue'
  | 'you-owe-total'
  | 'money-on-hand'
  | 'total-assets'
  | 'total-owed'
  | 'net-worth'
  | 'usual-monthly-costs'
  | 'runway-months';

export type GlossaryCategory =
  | 'Money and what it is doing'
  | 'What you own and owe'
  | 'People you deal with'
  | 'Selling and spending'
  | 'Equipment and stock'
  | 'Reports'
  | 'Ratios and health checks'
  | 'Timing'
  | 'How the records work'
  | 'The ideas behind the rules';

export interface GlossaryEntry {
  /** Stable id — the mode system's `TermKey` where one exists. Used by term
   * tooltips, first-run notes and the `?term=` deep link, so it never
   * changes once shipped. */
  key: string;
  /** §13.2 Simple column — what appears in Simple mode. */
  simpleTerm: string;
  /** §13.2 Accounting column — available in both modes (V-02). */
  accountingTerm: string;
  /** Exactly two sentences. Safe to show in Simple mode. */
  explanation: string;
  category: GlossaryCategory;
  /** The reader's own figure, where one exists. */
  figure?: FigureKey;
  /** Search input only, never rendered — including vocabulary the product
   * itself never says. Someone taught "debtors" must still find this. */
  aliases?: string[];
}

export const GLOSSARY: readonly GlossaryEntry[] = [
  {
    key: 'accountsReceivable',
    simpleTerm: 'Money owed to you',
    accountingTerm: 'Accounts receivable',
    explanation:
      'Work you have already delivered and billed, where the payment has not arrived yet. It counts as yours because you earned it, but you cannot spend it until it lands.',
    category: 'Money and what it is doing',
    figure: 'owed-to-you-total',
    aliases: ['receivables', 'debtors', 'AR', 'unpaid invoices', 'owed'],
  },
  {
    key: 'accountsPayable',
    simpleTerm: 'Money you owe',
    accountingTerm: 'Accounts payable',
    explanation:
      'Bills you have received and accepted but have not paid yet. The cost already belongs to this month even though the money is still sitting in your account.',
    category: 'Money and what it is doing',
    figure: 'you-owe-total',
    aliases: ['payables', 'creditors', 'AP', 'unpaid bills'],
  },
  {
    key: 'moneyAccounts',
    simpleTerm: 'Where you keep money',
    accountingTerm: 'Money locations',
    explanation:
      'Each separate place your money actually sits: a bank account, a mobile wallet, the cash drawer. Keeping them apart is what lets you check a figure on screen against a real balance.',
    category: 'Money and what it is doing',
    figure: 'money-on-hand',
    aliases: ['cash', 'bank accounts', 'wallet', 'petty cash', 'bkash'],
  },
  {
    key: 'runway',
    simpleTerm: 'How long your money lasts',
    accountingTerm: 'Runway',
    explanation:
      'How many months you could keep paying your usual costs if nothing new came in. It is an early warning rather than a forecast, and it moves every time a large bill is paid.',
    category: 'Money and what it is doing',
    figure: 'runway-months',
    aliases: ['months of cover', 'burn rate'],
  },
  {
    key: 'aging',
    simpleTerm: 'How overdue',
    accountingTerm: 'Aging',
    explanation:
      'A breakdown of unpaid amounts by how long each one has been outstanding. Almost all of the risk sits in the oldest column, so that is the one to read first.',
    category: 'Money and what it is doing',
    figure: 'owed-to-you-overdue',
    aliases: ['ageing', 'overdue', 'buckets', '30 60 90'],
  },

  {
    key: 'assets',
    simpleTerm: 'What you own',
    accountingTerm: 'Assets',
    explanation:
      'Everything the business holds that has value: money, equipment, stock, and what customers still owe you. It is the whole list, not only the cash.',
    category: 'What you own and owe',
    figure: 'total-assets',
    aliases: ['assets', 'property', 'resources'],
  },
  {
    key: 'liabilities',
    simpleTerm: 'What you owe',
    accountingTerm: 'Liabilities',
    explanation:
      'Everything the business has promised to hand over to someone else: unpaid bills, loans, and money taken in advance. These are claims on money you have not spent yet, which is why they are worth reading before you commit it.',
    category: 'What you own and owe',
    figure: 'total-owed',
    aliases: ['liabilities', 'debts', 'loans', 'obligations'],
  },
  {
    key: 'equity',
    simpleTerm: "What's left",
    accountingTerm: "Owner's equity",
    explanation:
      'What would remain for you if the business sold everything it owns and settled everything it owes. It moves when the business makes or loses money, and when you put money in or take money out.',
    category: 'What you own and owe',
    figure: 'net-worth',
    aliases: ['equity', 'your share', 'capital', 'net worth'],
  },
  {
    key: 'retainedEarnings',
    simpleTerm: 'Profit kept in the business',
    accountingTerm: 'Retained earnings',
    explanation:
      'The profit from earlier months that you left in the business rather than taking out. It is a running total from the day the business started, not a figure for this month alone.',
    category: 'What you own and owe',
    aliases: ['retained earnings', 'reserves'],
  },
  {
    key: 'retainedEarningsStatement',
    simpleTerm: 'Profit kept in the business',
    accountingTerm: 'Statement of Retained Earnings',
    explanation:
      'A short report showing what you started the period with, what the period added or took away, and what you ended with. It exists to make the jump between two periods explainable in one line each.',
    category: 'Reports',
    aliases: ['statement of retained earnings', 'equity movement'],
  },
  {
    key: 'drawings',
    simpleTerm: 'Money you took out for yourself',
    accountingTerm: "Owner's drawings",
    explanation:
      'Money moved out of the business to you, for your own use. It reduces your share of the business and it is not a running cost, so it never changes the profit figure.',
    category: 'What you own and owe',
    aliases: ['drawings', 'distributions', 'withdrawal', 'salary'],
  },
  {
    key: 'suspenseAccount',
    simpleTerm: 'Where the difference is parked',
    accountingTerm: 'Suspense account',
    explanation:
      'A holding place for an amount you know moved but cannot yet name. It is meant to be emptied, and anything still sitting in it after a week is a question nobody has answered.',
    category: 'What you own and owe',
    aliases: ['suspense', 'unidentified', 'holding'],
  },

  {
    key: 'costOfGoodsSold',
    simpleTerm: 'What your sales cost you',
    accountingTerm: 'Cost of goods sold',
    explanation:
      'The direct cost of the specific things you sold: what you paid for them, plus what it cost to get them to you. Rent and salaries are not part of it, because they do not rise and fall with each individual sale.',
    category: 'Selling and spending',
    aliases: ['COGS', 'cost of sales', 'direct cost'],
  },
  {
    key: 'grossProfit',
    simpleTerm: 'Left after cost',
    accountingTerm: 'Gross profit',
    explanation:
      'Your sales, minus what those sales cost you. It shows whether your prices cover your product costs, before any of your running costs come off.',
    category: 'Selling and spending',
    aliases: ['gross profit', 'margin'],
  },
  {
    key: 'operatingExpenses',
    simpleTerm: 'Running costs',
    accountingTerm: 'Operating expenses',
    explanation:
      'The cost of keeping the business open at all: rent, salaries, internet, software. They do not move with how much you sold, which is why a healthy price on every sale can still end the month at a loss.',
    category: 'Selling and spending',
    figure: 'usual-monthly-costs',
    aliases: ['overheads', 'opex', 'expenses', 'fixed costs'],
  },
  {
    key: 'operatingProfit',
    simpleTerm: 'Profit from trading',
    accountingTerm: 'Operating profit',
    explanation:
      'What the business earned from its ordinary work, before interest and tax. It is the honest measure of whether the trade itself pays for itself.',
    category: 'Selling and spending',
    aliases: ['operating income', 'EBIT'],
  },
  {
    key: 'netIncome',
    simpleTerm: 'Profit for the month',
    accountingTerm: 'Net income',
    explanation:
      'What is left once every cost for the period has come off your sales. A positive figure is not the same as money in the bank, which is why it is worth reading beside where your cash went.',
    category: 'Selling and spending',
    aliases: ['net profit', 'bottom line', 'profit before tax'],
  },
  {
    key: 'freightIn',
    simpleTerm: 'Delivery in',
    accountingTerm: 'Freight-in',
    explanation:
      'What you paid to have goods delivered to you. It belongs with the cost of those goods rather than with your running costs, because you would not have paid it without the purchase.',
    category: 'Selling and spending',
    aliases: ['freight', 'shipping in', 'carriage', 'delivery charge'],
  },

  {
    key: 'inventory',
    simpleTerm: 'Stock',
    accountingTerm: 'Inventory',
    explanation:
      'Goods you have bought or made and still hold, waiting to be sold. It is money sitting on a shelf, so it counts as something you own right up until the day it sells.',
    category: 'Equipment and stock',
    aliases: ['inventory', 'goods', 'stock on hand'],
  },
  {
    key: 'stockLoss',
    simpleTerm: 'Stock loss',
    accountingTerm: 'Inventory write-down',
    explanation:
      'Stock you paid for that is no longer there to sell: broken, expired, miscounted or taken. It has to be recorded as a cost, because treating it as still on the shelf overstates what you own.',
    category: 'Equipment and stock',
    aliases: ['shrinkage', 'write-down', 'wastage', 'spoilage', 'damage'],
  },
  {
    key: 'depreciation',
    simpleTerm: 'Wear on your equipment',
    accountingTerm: 'Depreciation',
    explanation:
      'Equipment you will use for years is not charged to the one month you bought it; a share of the cost is charged to each month it serves. Otherwise a single purchase would wreck one good month and quietly flatter every month after it.',
    category: 'Equipment and stock',
    aliases: ['depreciation', 'spreading the cost', 'amortisation', 'amortization', 'wear'],
  },
  {
    key: 'accumulatedDepreciation',
    simpleTerm: 'Written off so far',
    accountingTerm: 'Accumulated depreciation',
    explanation:
      "The total share of an item's cost that has already been charged to past months. Take it off what you paid and you have the amount the item still carries in your records.",
    category: 'Equipment and stock',
    aliases: ['accumulated depreciation', 'written down'],
  },
  {
    key: 'netBookValue',
    simpleTerm: 'Worth on your books',
    accountingTerm: 'Net book value',
    explanation:
      'What you paid for something, less the part of its cost already charged to past months. It is a record of cost not yet used up, never an estimate of what the item would fetch if you sold it today.',
    category: 'Equipment and stock',
    aliases: ['net book value', 'NBV', 'carrying amount', 'book value'],
  },
  {
    key: 'fifo',
    simpleTerm: 'Oldest stock goes first',
    accountingTerm: 'FIFO',
    explanation:
      'A rule for deciding which units you sold when the same item cost different amounts on different days: the oldest ones count as sold first. The rule you choose changes both your reported profit and the value of the stock still on the shelf.',
    category: 'Equipment and stock',
    aliases: ['FIFO', 'first in first out'],
  },
  {
    key: 'lifo',
    simpleTerm: 'Newest stock goes first',
    accountingTerm: 'LIFO',
    explanation:
      'The opposite rule: the units you bought most recently count as sold first. While prices are rising it reports a lower profit than the oldest-first rule does, on exactly the same sales.',
    category: 'Equipment and stock',
    aliases: ['LIFO', 'last in first out'],
  },
  {
    key: 'weightedAverageCost',
    simpleTerm: 'Average what you paid',
    accountingTerm: 'Weighted average cost',
    explanation:
      'Rather than tracking each batch separately, every unit carries the average of what you paid across all of them. It smooths out price swings and is the easiest of the three rules to keep straight by hand.',
    category: 'Equipment and stock',
    aliases: ['weighted average', 'average cost'],
  },

  {
    key: 'balanceSheet',
    simpleTerm: 'What you own & owe',
    accountingTerm: 'Balance Sheet',
    explanation:
      'A snapshot, on one date, of everything the business holds and everything it has promised to pay, with your share as the difference. It answers where the business stands today, not how this month went.',
    category: 'Reports',
    aliases: ['balance sheet', 'statement of financial position'],
  },
  {
    key: 'incomeStatement',
    simpleTerm: 'What you made',
    accountingTerm: 'Profit & Loss',
    explanation:
      'Your sales and your costs across a stretch of time, ending in the profit or loss for that stretch. It only means anything read over a period, never for a single day.',
    category: 'Reports',
    aliases: ['profit and loss', 'P&L', 'income statement'],
  },
  {
    key: 'cashFlowStatement',
    simpleTerm: 'Where your cash went',
    accountingTerm: 'Cash Flow Statement',
    explanation:
      'Where money actually came in from and went out to over a period, separately from whether you earned it or owed it. A profitable month can still be a month you ran short, and this is where that shows.',
    category: 'Reports',
    aliases: ['cash flow', 'cashflow'],
  },
  {
    key: 'trialBalance',
    simpleTerm: 'Check everything adds up',
    accountingTerm: 'Trial balance',
    explanation:
      'A list of every category with its running total, used to confirm the two sides of your records still agree. When they do not agree, something was recorded incompletely, and this is the first place it shows.',
    category: 'Reports',
    aliases: ['trial balance'],
  },
  {
    key: 'chartOfAccounts',
    simpleTerm: 'Categories',
    accountingTerm: 'Chart of accounts',
    explanation:
      'The named buckets every amount is sorted into, so the same kind of money always lands in the same place. Keeping the list short and stable is what makes one month comparable with the next.',
    category: 'Reports',
    aliases: ['chart of accounts', 'COA', 'account list', 'categories'],
  },
  {
    key: 'openingBalance',
    simpleTerm: 'Starting balance',
    accountingTerm: 'Opening balance',
    explanation:
      'What a category held on the first day of the period you are reading. It is not a new fact — it is where the previous period finished.',
    category: 'Reports',
    aliases: ['opening balance', 'brought forward', 'b/f'],
  },
  {
    key: 'closingBalance',
    simpleTerm: 'Balance at the end',
    accountingTerm: 'Closing balance',
    explanation:
      'What a category held on the last day of the period you are reading. The gap between it and the starting balance is everything that happened in between.',
    category: 'Reports',
    aliases: ['closing balance', 'carried forward', 'c/f'],
  },

  {
    key: 'accrualBasis',
    simpleTerm: 'When the work happened',
    accountingTerm: 'Accrual basis',
    explanation:
      'Income and costs are counted in the month the work actually happened, whatever month the money moves. This is the view that tells you whether a month genuinely made money.',
    category: 'Timing',
    aliases: ['accruals', 'earned basis', 'matching'],
  },
  {
    key: 'cashBasis',
    simpleTerm: 'When the money moved',
    accountingTerm: 'Cash basis',
    explanation:
      'Income and costs are counted on the day money actually enters or leaves your account. It answers a different question: not whether you earned it, but whether you have it.',
    category: 'Timing',
    aliases: ['cash basis', 'receipts and payments'],
  },
  {
    key: 'prepaidExpenses',
    simpleTerm: 'Money you paid ahead',
    accountingTerm: 'Prepaid expenses',
    explanation:
      'Money already handed over for something you receive later, such as a year of insurance paid in one go. Until you have had the benefit, it is still something you own rather than a cost of this month.',
    category: 'Timing',
    aliases: ['prepaid', 'prepayment', 'paid in advance'],
  },
  {
    key: 'deferredRevenue',
    simpleTerm: "Money you've been paid for work not done",
    accountingTerm: 'Deferred revenue',
    explanation:
      'A customer has paid you, but you have not delivered yet. The money is in your account and it is not yours to count as earned until the work is finished.',
    category: 'Timing',
    aliases: ['deferred revenue', 'unearned revenue', 'advance', 'deposit taken'],
  },
  {
    key: 'accruedExpenses',
    simpleTerm: 'Used but not yet billed',
    accountingTerm: 'Accrued expenses',
    explanation:
      'Something you have already used this month, where the bill has not arrived yet. Counting it now keeps the month honest instead of pushing the cost into whichever month the paperwork happens to land.',
    category: 'Timing',
    aliases: ['accrued', 'accruals', 'unbilled', 'estimate'],
  },
  {
    key: 'periodClose',
    simpleTerm: 'Closing the month',
    accountingTerm: 'Period close',
    explanation:
      'The short routine at the end of a month: check everything is in, then lock the month so its figures stop moving. After that, anything missed is put right with a new dated correction rather than by changing what is already there.',
    category: 'Timing',
    aliases: ['period close', 'month end', 'lock period', 'close'],
  },

  {
    key: 'recordedEntry',
    simpleTerm: 'What we recorded',
    accountingTerm: 'Journal entry',
    explanation:
      'The permanent record the system writes the moment you say what happened. Every one is dated, numbered and kept, and none is edited or removed afterwards.',
    category: 'How the records work',
    aliases: ['journal entry', 'transaction', 'record'],
  },
  {
    key: 'reversal',
    simpleTerm: 'Correction',
    accountingTerm: 'Reversal',
    explanation:
      'How a mistake is fixed: a new, dated record that cancels the original, with both left visible. Nothing is deleted, so anyone reading later can see what went wrong and when it was put right.',
    category: 'How the records work',
    aliases: ['reversal', 'undo', 'fix', 'void', 'delete'],
  },
  {
    key: 'reconciliation',
    simpleTerm: 'Bank matching',
    accountingTerm: 'Reconciliation',
    explanation:
      "Comparing your own record of money in and out against the bank's statement, line by line. The point is to find what one side has and the other does not, before it becomes a balance you trust and should not.",
    category: 'How the records work',
    aliases: ['reconciliation', 'reconcile', 'statement match'],
  },
  {
    key: 'mfa',
    simpleTerm: 'Two-step sign-in',
    accountingTerm: 'Two-step sign-in (MFA)',
    explanation:
      'A second proof of who you are, taken from your phone, on top of your password. It means a stolen password on its own is not enough to open your books.',
    category: 'How the records work',
    aliases: ['MFA', '2FA', 'TOTP', 'authenticator', 'security'],
  },

  // ══════════════════════════════════════════════════════════════════════
  //  Everything below closes the gap against Document 1's concept list.
  //
  //  The glossary explained 43 of that document's 200 concepts. The rest
  //  had never been written down anywhere a reader could reach, and the
  //  coverage test could not see it because it graded the file against the
  //  mode dictionary — a list this file already satisfied by construction.
  //  `syllabus-coverage.ts` now names every concept and which entry
  //  answers it, and the test grades against THAT.
  //
  //  Same three rules as everything above: original wording (FR-186),
  //  exactly two sentences, and no Tier 1 term outside `accountingTerm`
  //  and `aliases` (V-01/V-02).
  // ══════════════════════════════════════════════════════════════════════

  {
    key: 'interest',
    simpleTerm: 'The cost of borrowing',
    accountingTerm: 'Interest',
    explanation:
      'What a lender charges you for the use of their money, building up day by day across the life of the loan. It belongs to the months you had the money, not to the month you finally hand it back.',
    category: 'Money and what it is doing',
    aliases: ['interest', 'finance cost', 'loan charge', 'profit rate'],
  },

  {
    key: 'accountingEquation',
    simpleTerm: 'What you own, what you owe, what is left',
    accountingTerm: 'The accounting equation',
    explanation:
      'Everything the business holds was paid for either by someone you owe or by you, so those two together always account for all of it. Nothing you record can break that, which is why a figure that fails to balance is a signal worth chasing rather than a rounding problem to shrug at.',
    category: 'What you own and owe',
    figure: 'net-worth',
    aliases: ['accounting equation', 'assets equals liabilities plus equity', 'balance', 'formula'],
  },
  {
    key: 'fixedAssets',
    simpleTerm: 'Things you bought to keep',
    accountingTerm: 'Property, plant and equipment',
    explanation:
      'Items bought to use for years rather than to sell: a van, a laptop, the shop fittings. Because they serve many months, their cost is spread across those months instead of landing entirely on the one you paid.',
    category: 'What you own and owe',
    aliases: ['fixed assets', 'PPE', 'property plant and equipment', 'capital items', 'equipment'],
  },
  {
    key: 'loan',
    simpleTerm: 'Money you borrowed',
    accountingTerm: 'Notes payable',
    explanation:
      'Money a bank, a lender or a person has given you that has to go back, usually with a charge for the use of it. What you will repay within the next twelve months is shown as a near-term claim and the rest as a longer one, because those two mean very different things for your cash.',
    category: 'What you own and owe',
    aliases: ['loan', 'borrowing', 'notes payable', 'term loan', 'debt', 'mortgage'],
  },
  {
    key: 'ownerCapital',
    simpleTerm: 'Money you put in',
    accountingTerm: 'Contributed capital',
    explanation:
      'Money you or another owner put into the business out of your own pocket. It increases your share of the business and it is not income, because nobody paid you for anything.',
    category: 'What you own and owe',
    aliases: ['capital', 'contributed capital', 'owner money', 'investment', 'share capital'],
  },
  {
    key: 'currentAsset',
    simpleTerm: 'Things that turn into money soon',
    accountingTerm: 'Current asset',
    explanation:
      'What you expect to become cash within a year: the money in your accounts, what customers owe you, the stock on your shelves. Reading these apart from the long-lived items is what tells you whether the next few months can pay for themselves.',
    category: 'What you own and owe',
    aliases: [
      'current assets',
      'short-term assets',
      'liquid assets',
      'non-current',
      'long-term assets',
    ],
  },
  {
    key: 'currentLiability',
    simpleTerm: 'What you owe soon',
    accountingTerm: 'Current liability',
    explanation:
      'Everything you have to settle within a year: supplier bills, tax due, the next twelve months of a loan. Anything with longer to run is shown separately, because a debt due next week and a debt due in five years are not the same problem.',
    category: 'What you own and owe',
    aliases: ['current liabilities', 'short-term debt', 'due within a year', 'long-term liability'],
  },
  {
    key: 'subCategories',
    simpleTerm: 'Categories inside categories',
    accountingTerm: 'Parent accounts and subaccounts',
    explanation:
      'A broad category can hold narrower ones underneath it, so a report can show either the single total or the detail behind it. Grouping this way keeps a summary readable without throwing away the breakdown that explains it.',
    category: 'What you own and owe',
    aliases: ['subaccounts', 'parent account', 'hierarchy', 'rollup', 'sub-category'],
  },
  {
    key: 'archiving',
    simpleTerm: 'Retiring something you no longer use',
    accountingTerm: 'Archiving',
    explanation:
      'Taking a category, customer or supplier out of the lists you pick from, without touching anything they were part of. Nothing here is ever destroyed, because a record that vanishes takes the explanation of past figures with it.',
    category: 'What you own and owe',
    aliases: ['archive', 'inactive', 'deactivate', 'delete', 'remove', 'retire', 'hide'],
  },
  {
    key: 'offsettingAccount',
    simpleTerm: 'A category that reduces another',
    accountingTerm: 'Contra account',
    explanation:
      'A category whose only purpose is to subtract from a companion one, so that both the original figure and the amount taken off stay visible. Wear on equipment is the one you will meet: what you paid stays exactly where it is, and what has been used up sits beside it.',
    category: 'What you own and owe',
    aliases: ['contra', 'contra account', 'offset', 'netting', 'reduction account'],
  },
  {
    key: 'temporaryCategories',
    simpleTerm: 'Categories that restart each period',
    accountingTerm: 'Temporary and permanent accounts',
    explanation:
      'Sales, costs and owner withdrawals measure one period only and are reset to nothing when it ends. What you own, what you owe and your share carry straight on, which is why those figures make sense on a date and the others only across a stretch of time.',
    category: 'What you own and owe',
    aliases: ['temporary accounts', 'permanent accounts', 'nominal accounts', 'real accounts'],
  },
  {
    key: 'incomeSummary',
    simpleTerm: 'The end-of-period holding place',
    accountingTerm: 'Income Summary',
    explanation:
      'A category used only at the end of a period, where that period’s sales and costs meet so their difference can be worked out in one place. It holds nothing before or after, which is what makes the period’s result traceable to a single figure.',
    category: 'What you own and owe',
    aliases: ['income summary', 'clearing account', 'profit and loss account'],
  },

  {
    key: 'client',
    simpleTerm: 'Customer',
    accountingTerm: 'Customer account',
    explanation:
      'Someone who buys from you, with a running record of what they have been billed and what they have paid. Keeping each one separate is what lets you see who is slow, rather than only that something is slow.',
    category: 'People you deal with',
    figure: 'owed-to-you-total',
    aliases: ['customer', 'client', 'debtor', 'buyer', 'account customer'],
  },
  {
    key: 'invoice',
    simpleTerm: 'Bill you send',
    accountingTerm: 'Invoice',
    explanation:
      'The document telling a customer what they owe you and by when. Sending it turns finished work into money owed to you, so the date on it starts the clock on being paid.',
    category: 'People you deal with',
    aliases: ['invoice', 'sales invoice', 'bill out', 'tax invoice'],
  },
  {
    key: 'creditSale',
    simpleTerm: 'Sold now, paid later',
    accountingTerm: 'Credit sale',
    explanation:
      'You hand over the work or the goods today and agree the money will follow. The sale counts from the day you delivered, which is why a strong month for sales and a strong month for cash are often two different months.',
    category: 'People you deal with',
    figure: 'owed-to-you-total',
    aliases: ['credit sale', 'sale on account', 'terms', 'sold on account', 'on tick'],
  },
  {
    key: 'customerReceipt',
    simpleTerm: 'Money arriving against a bill',
    accountingTerm: 'Customer receipt',
    explanation:
      'A customer settling something you had already billed them for. It is not new income — the income was counted the day you delivered, and this is only the money catching up.',
    category: 'People you deal with',
    aliases: ['receipt', 'collection', 'customer payment', 'payment in', 'money received'],
  },
  {
    key: 'badDebt',
    simpleTerm: 'Money you have given up on',
    accountingTerm: 'Bad debt',
    explanation:
      'An amount a customer owes you that you no longer expect to see. Writing it off is not giving up on chasing it; it is refusing to keep a figure in your own records that you do not believe.',
    category: 'People you deal with',
    figure: 'owed-to-you-overdue',
    aliases: ['bad debt', 'write-off', 'uncollectible', 'irrecoverable', 'gone bad'],
  },
  {
    key: 'vendor',
    simpleTerm: 'Supplier',
    accountingTerm: 'Vendor account',
    explanation:
      'Someone you buy from, with a running record of what they have billed you and what you have paid. A bill from them becomes a cost the day you receive the goods or the service, not the day you settle it.',
    category: 'People you deal with',
    figure: 'you-owe-total',
    aliases: ['vendor', 'supplier', 'creditor', 'seller', 'trader'],
  },
  {
    key: 'supplierPayment',
    simpleTerm: 'Paying a supplier’s bill',
    accountingTerm: 'Vendor payment',
    explanation:
      'Settling something a supplier had already billed you for. It is not a new cost — the cost was counted when you received what you bought, and this only moves the money.',
    category: 'People you deal with',
    aliases: ['payment', 'pay bill', 'settlement', 'payment out', 'money paid'],
  },

  {
    key: 'otherIncomeAndCosts',
    simpleTerm: 'One-offs outside your usual work',
    accountingTerm: 'Non-operating items',
    explanation:
      'Money in or out that has nothing to do with your normal trade and is unlikely to happen again: a legal settlement, a one-off grant, a charge on a loan. They are kept apart so the figure for your ordinary trading stays comparable from one month to the next.',
    category: 'Selling and spending',
    aliases: ['non-operating', 'other income', 'other expenses', 'exceptional', 'one-off'],
  },
  {
    key: 'incomeTax',
    simpleTerm: 'Tax on your profit',
    accountingTerm: 'Income tax expense and income tax payable',
    explanation:
      'The share of your profit that goes to the tax authority, counted as a cost of the period that earned it. What has been charged but not yet handed over sits as something you owe until the day it is paid.',
    category: 'Selling and spending',
    aliases: ['income tax', 'tax', 'corporation tax', 'tax payable', 'tax expense'],
  },

  {
    key: 'straightLine',
    simpleTerm: 'The same amount every period',
    accountingTerm: 'Straight-line depreciation',
    explanation:
      'The plainest way of spreading an item’s cost: work out what it will lose over its life and charge an equal share to each period it serves. It suits anything that wears out steadily rather than fast at the start.',
    category: 'Equipment and stock',
    aliases: ['straight line', 'straight-line', 'equal instalments', 'SLM'],
  },
  {
    key: 'usefulLife',
    simpleTerm: 'How long it will serve you',
    accountingTerm: 'Useful life',
    explanation:
      'How many years you expect to get real use out of something before it is replaced. It is your own judgement about your own business rather than a fixed number, and it decides how much of the cost lands on each year.',
    category: 'Equipment and stock',
    aliases: ['useful life', 'life', 'expected life', 'legal life', 'lifespan'],
  },
  {
    key: 'salvageValue',
    simpleTerm: 'What it will be worth at the end',
    accountingTerm: 'Salvage value',
    explanation:
      'What you expect to get for an item once you have finished with it, whether by selling it or scrapping it. Only the difference between what you paid and that figure is spread across the years, because that difference is what you actually use up.',
    category: 'Equipment and stock',
    aliases: ['salvage', 'residual value', 'scrap value', 'depreciable cost', 'trade-in value'],
  },
  {
    key: 'disposal',
    simpleTerm: 'Selling or scrapping equipment',
    accountingTerm: 'Disposal, gain and loss on sale',
    explanation:
      'When an item leaves the business, both what you paid for it and everything already charged against it come out of the records together. Whatever you received above or below what it still carried shows up as a one-off gain or a one-off cost, whichever is needed to make the two sides meet.',
    category: 'Equipment and stock',
    aliases: [
      'disposal',
      'sale of asset',
      'gain on sale',
      'loss on sale',
      'scrapped',
      'sold equipment',
    ],
  },
  {
    key: 'decliningBalance',
    simpleTerm: 'More in the early years',
    accountingTerm: 'Double declining balance',
    explanation:
      'A faster way of spreading a cost: a fixed rate applied each period to whatever value the item still carries, so the early years take the largest share. It suits things that lose most of their worth the moment they are first used, with a final adjustment so the figure lands exactly where it should.',
    category: 'Equipment and stock',
    aliases: ['declining balance', 'double declining', 'reducing balance', 'accelerated'],
  },
  {
    key: 'unitsOfProduction',
    simpleTerm: 'Spread by how much it is used',
    accountingTerm: 'Units of production',
    explanation:
      'Rather than spreading a cost by time, spread it by work done: a cost per unit, multiplied by the units the item produced in the period. It suits a machine that sits idle for months and then runs flat out.',
    category: 'Equipment and stock',
    aliases: ['units of production', 'usage based', 'per unit', 'activity method'],
  },
  {
    key: 'intangibleAsset',
    simpleTerm: 'Something you own that you cannot touch',
    accountingTerm: 'Intangible asset',
    explanation:
      'A real, identifiable thing of value with no physical form: a patent, a trademark, a licence you bought. It can be worth as much to the business as a machine, and its cost is spread over its life in the same way.',
    category: 'Equipment and stock',
    aliases: ['intangible', 'patent', 'trademark', 'copyright', 'licence', 'brand'],
  },
  {
    key: 'amortisation',
    simpleTerm: 'Spreading the cost of what you cannot touch',
    accountingTerm: 'Amortisation',
    explanation:
      'The same idea as spreading the cost of a machine, applied instead to a patent, a licence or a trademark. The stretch used is the shorter of how long the right legally lasts and how long you expect it to be worth having.',
    category: 'Equipment and stock',
    aliases: ['amortisation', 'amortization', 'accumulated amortisation', 'writing down'],
  },
  {
    key: 'perpetualInventory',
    simpleTerm: 'Counting stock as it moves',
    accountingTerm: 'Perpetual inventory',
    explanation:
      'Every purchase and every sale updates what you hold, item by item, as it happens. You always know what is on the shelf and exactly what the goods you sold cost you, at the price of recording each movement.',
    category: 'Equipment and stock',
    aliases: ['perpetual', 'continuous inventory', 'live stock', 'real time stock'],
  },
  {
    key: 'periodicInventory',
    simpleTerm: 'Counting stock now and then',
    accountingTerm: 'Periodic inventory',
    explanation:
      'You count what is left at intervals and work backwards: what you started with, plus what you bought, less what is still there, must have been sold. It is far less work, and it quietly treats anything broken, expired or taken as though it had been sold.',
    category: 'Equipment and stock',
    aliases: [
      'periodic',
      'stocktake',
      'physical count',
      'closing stock',
      'goods available for sale',
    ],
  },

  {
    key: 'comparativeFigures',
    simpleTerm: 'This period beside the last',
    accountingTerm: 'Comparative figures',
    explanation:
      'The same report shown for two periods side by side, so the movement between them is visible rather than remembered. A rise in what customers owe you can mean more sales or slower payment, and only the two columns together begin to tell you which.',
    category: 'Reports',
    aliases: ['comparative', 'prior period', 'side by side', 'year on year', 'month on month'],
  },
  {
    key: 'cashFlowSections',
    simpleTerm: 'The three places cash comes from',
    accountingTerm: 'Operating, investing and financing activities',
    explanation:
      'Cash from your ordinary trade, cash from buying or selling long-lived things, and cash from owners and lenders are each shown separately. A month that looks healthy overall reads very differently once you see the cash arrived from a loan rather than from customers.',
    category: 'Reports',
    aliases: [
      'operating activities',
      'investing activities',
      'financing activities',
      'cash sections',
    ],
  },
  {
    key: 'directAndIndirect',
    simpleTerm: 'Two ways of laying out where cash went',
    accountingTerm: 'Direct and indirect presentation',
    explanation:
      'One form lists the money actually received and paid; the other starts from profit and works back to cash by removing everything counted but never moved. Both end at the same figure, and the first is easier to read while the second shows exactly why profit and cash differ.',
    category: 'Reports',
    aliases: ['direct method', 'indirect method', 'cash flow presentation'],
  },
  {
    key: 'pointInTimeVsPeriod',
    simpleTerm: 'A photograph or a film',
    accountingTerm: 'Point-in-time and period reporting',
    explanation:
      'Some reports state where the business stands on one date, and some cover everything that happened across a stretch of time. Reading one as though it were the other is the most common way a perfectly correct report gets misunderstood.',
    category: 'Reports',
    aliases: ['as of', 'for the period', 'snapshot', 'point in time', 'period of time'],
  },
  {
    key: 'accountTypes',
    simpleTerm: 'The five kinds of category',
    accountingTerm: 'Account types',
    explanation:
      'Everything you record lands in one of five kinds: what you own, what you owe, your share, what you earn and what you spend. Every report here is built by grouping those five, which is why putting something in the wrong kind moves it to the wrong page.',
    category: 'Reports',
    aliases: [
      'account types',
      'five types',
      'classification',
      'asset liability equity revenue expense',
    ],
  },
  {
    key: 'singleCategoryView',
    simpleTerm: 'One category, laid out on paper',
    accountingTerm: 'T-account',
    explanation:
      'The pencil-and-paper way of showing a single category, with what came in on one side and what went out on the other. This product shows the same information as a running list on the category’s own page, which is easier to read and holds far more history.',
    category: 'Reports',
    aliases: ['T account', 'T-account', 'ledger card', 'account view', 'two columns'],
  },
  {
    key: 'runningBalance',
    simpleTerm: 'The balance after each event',
    accountingTerm: 'Running balance',
    explanation:
      'Each line on a category’s own page shows what the balance became after that event, not only the amount that moved. Reading down the column is how you find the exact record where a figure first started to look wrong.',
    category: 'Reports',
    aliases: [
      'running balance',
      'running total',
      'movement',
      'account activity',
      'period movement',
    ],
  },
  {
    key: 'theRecordBook',
    simpleTerm: 'The complete record',
    accountingTerm: 'General ledger',
    explanation:
      'Everything you have ever recorded, held in one place and never edited. Every report in this product is worked out from it afresh each time you ask, which is why no figure here is a stored number that could quietly drift.',
    category: 'Reports',
    aliases: ['general ledger', 'ledger', 'the books', 'master record', 'all entries'],
  },

  {
    key: 'currentRatio',
    simpleTerm: 'Can you cover the next year',
    accountingTerm: 'Current ratio',
    explanation:
      'What you expect to turn into cash within a year, set against what you have to pay within a year. Below one means the coming twelve months already owe out more than they are due to bring in.',
    category: 'Ratios and health checks',
    aliases: ['current ratio', 'liquidity', 'working capital ratio'],
  },
  {
    key: 'quickRatio',
    simpleTerm: 'Can you cover it without selling stock',
    accountingTerm: 'Quick ratio',
    explanation:
      'The same comparison with stock left out, because stock has to find a buyer before it is money. It is the harsher of the two measures and the one a lender is more likely to ask about.',
    category: 'Ratios and health checks',
    aliases: ['quick ratio', 'acid test', 'acid-test ratio'],
  },
  {
    key: 'returnOnAssets',
    simpleTerm: 'What your things earn you',
    accountingTerm: 'Return on assets',
    explanation:
      'Profit set against everything the business holds, which says how hard those holdings are working. Two businesses can make the same profit while one of them needed three times as much equipment to do it.',
    category: 'Ratios and health checks',
    aliases: ['return on assets', 'ROA', 'asset return'],
  },
  {
    key: 'returnOnEquity',
    simpleTerm: 'What your own money earns you',
    accountingTerm: 'Return on equity',
    explanation:
      'Profit set against your own share of the business, which says what your money in here is earning. It is the figure to hold up against what the same money would have earned somewhere else.',
    category: 'Ratios and health checks',
    aliases: ['return on equity', 'ROE', 'owner return'],
  },
  {
    key: 'grossProfitMargin',
    simpleTerm: 'How much of a sale you keep',
    accountingTerm: 'Gross profit margin',
    explanation:
      'The share of each sale left over after what those goods cost you, before any running costs come off. It is the first figure to check when sales are rising and the profit is not.',
    category: 'Ratios and health checks',
    aliases: ['gross margin', 'margin', 'gross profit margin', 'markup', 'percentage'],
  },
  {
    key: 'debtRatio',
    simpleTerm: 'How much of the business is borrowed',
    accountingTerm: 'Debt ratio',
    explanation:
      'What you owe, set against everything you hold, as a share. The higher it climbs, the more of what looks like yours is really somebody else’s claim.',
    category: 'Ratios and health checks',
    aliases: ['debt ratio', 'gearing', 'leverage ratio'],
  },
  {
    key: 'debtToEquity',
    simpleTerm: 'Borrowed money against your own',
    accountingTerm: 'Debt-to-equity ratio',
    explanation:
      'What outsiders have put in, set directly against what the owners have. It answers the same question as the measure above from the other side, and lenders tend to quote this one.',
    category: 'Ratios and health checks',
    aliases: ['debt to equity', 'D/E', 'gearing ratio'],
  },
  {
    key: 'leverage',
    simpleTerm: 'Borrowing cuts both ways',
    accountingTerm: 'The leverage trade-off',
    explanation:
      'Borrowing lets you trade with more than you own, which lifts your return when things go well. The same arrangement deepens the fall when they do not, because what you owe back does not shrink along with your takings.',
    category: 'Ratios and health checks',
    aliases: ['leverage', 'gearing', 'borrowing risk', 'trading on equity'],
  },
  {
    key: 'inventoryTurnover',
    simpleTerm: 'How fast stock sells',
    accountingTerm: 'Inventory turnover and inventory period',
    explanation:
      'How many times over you sold and replaced your average stock in a period, and how many days a typical item sat there before it went. Slow-moving stock is money on a shelf, and it is the first place to look when sales are fine and cash is not.',
    category: 'Ratios and health checks',
    aliases: [
      'inventory turnover',
      'stock turn',
      'days inventory',
      'inventory period',
      'average inventory',
    ],
  },
  {
    key: 'receivablesTurnover',
    simpleTerm: 'How fast customers pay',
    accountingTerm: 'Receivables turnover and average collection period',
    explanation:
      'How many times over you collected your average unpaid balance in a period, and how many days a typical bill took to come in. If that day count is drifting upward, your customers have quietly rewritten your payment terms for you.',
    category: 'Ratios and health checks',
    figure: 'owed-to-you-total',
    aliases: ['receivables turnover', 'collection period', 'days sales outstanding', 'DSO'],
  },

  {
    key: 'accountingPeriod',
    simpleTerm: 'The stretch a report covers',
    accountingTerm: 'Accounting period',
    explanation:
      'Business never stops, so it is cut into months, quarters and years in order to be reported on at all. Every figure covering a span belongs to exactly one of those, which is what makes two months comparable at all.',
    category: 'Timing',
    aliases: ['period', 'fiscal period', 'month', 'quarter', 'fiscal year', 'financial year'],
  },
  {
    key: 'accruedRevenue',
    simpleTerm: 'Earned but not yet billed',
    accountingTerm: 'Accrued revenue',
    explanation:
      'Work you have finished where the invoice has not gone out yet. Counting it in the month you did the work keeps that month honest, instead of pushing your own effort into whichever month the paperwork happens to land.',
    category: 'Timing',
    aliases: ['accrued revenue', 'unbilled', 'work in progress', 'earned not billed'],
  },
  {
    key: 'adjustingEntries',
    simpleTerm: 'The end-of-period tidy-up',
    accountingTerm: 'Adjusting entries',
    explanation:
      'The small set of records made at the end of a period so it reflects what actually happened rather than only what was paid: wear on equipment, costs used but not yet billed, money taken in advance and now earned. They are made before a period is closed, because closing it fixes in place the figures they exist to correct.',
    category: 'Timing',
    aliases: ['adjusting entries', 'adjustments', 'period end', 'accruals and prepayments'],
  },
  {
    key: 'priorPeriodCorrection',
    simpleTerm: 'Fixing something after a period is closed',
    accountingTerm: 'Prior-period adjustment',
    explanation:
      'A mistake found after a period has been sealed is put right in the period you are in now, carrying a reference back to the original. History stays exactly as it was reported, so a statement somebody has already read never changes underneath them.',
    category: 'Timing',
    aliases: ['prior period adjustment', 'restatement', 'correction', 'after close'],
  },
  {
    key: 'entryDate',
    simpleTerm: 'The date it counts from',
    accountingTerm: 'Entry date',
    explanation:
      'The date the thing actually happened, which is what decides the period it belongs to. It is not the date you typed it in, and the two being different is ordinary rather than a problem.',
    category: 'Timing',
    aliases: ['entry date', 'effective date', 'transaction date', 'backdate', 'value date'],
  },

  {
    key: 'accounting',
    simpleTerm: 'Keeping track of your money',
    accountingTerm: 'Accounting',
    explanation:
      'Recording what the business earns, spends, owns and owes, in a way that adds up. Read properly those records tell you the story of the business: what is growing, what is slipping, and what is quietly about to become a problem.',
    category: 'How the records work',
    aliases: ['accounting', 'books', 'finances', 'financial records'],
  },
  {
    key: 'bookkeeping',
    simpleTerm: 'Writing it down',
    accountingTerm: 'Bookkeeping',
    explanation:
      'The act of getting each thing that happened into the records, accurately and on time. Working out what those records then mean is a separate job, and this product exists to do the first one so you can spend your attention on the second.',
    category: 'How the records work',
    aliases: ['bookkeeping', 'data entry', 'recording', 'keeping books'],
  },
  {
    key: 'transaction',
    simpleTerm: 'Something that happened with money',
    accountingTerm: 'Transaction',
    explanation:
      'Any event worth recording: a sale, a payment, money moved between two of your own accounts. You describe what happened and this product works out how it has to be written down, which is why one event can sometimes produce more than one record.',
    category: 'How the records work',
    aliases: ['transaction', 'event', 'activity', 'business event'],
  },
  {
    key: 'twoSides',
    simpleTerm: 'Every record has two sides',
    accountingTerm: 'Double-entry bookkeeping',
    explanation:
      'Every amount is written down twice: once for where it came from and once for where it went. The two must agree exactly, and that requirement is what makes a mistake show itself — a one-sided list, like the running total in a bank book, has nothing to disagree with.',
    category: 'How the records work',
    aliases: [
      'double entry',
      'double-entry',
      'debits and credits',
      'debit',
      'credit',
      'single entry',
    ],
  },
  {
    key: 'normalSide',
    simpleTerm: 'Which way a category grows',
    accountingTerm: 'Normal balance',
    explanation:
      'Each kind of category naturally builds in one direction: what you own and what you spend grow one way, while what you owe, your share and what you earn grow the other. A category sitting the opposite way round is not automatically an error, but it is always worth asking about.',
    category: 'How the records work',
    aliases: ['normal balance', 'abnormal balance', 'direction', 'increases and decreases', 'sign'],
  },
  {
    key: 'sourceDocument',
    simpleTerm: 'Your proof',
    accountingTerm: 'Source document',
    explanation:
      'The receipt, invoice or bill showing that a record describes something real rather than something remembered. Attaching it is what turns a figure into something you can still defend a year later, to a lender, to an auditor or to yourself.',
    category: 'How the records work',
    aliases: [
      'source document',
      'receipt',
      'proof',
      'evidence',
      'attachment',
      'supporting document',
    ],
  },
  {
    key: 'referenceNumber',
    simpleTerm: 'The record’s own number',
    accountingTerm: 'Reference number',
    explanation:
      'A permanent, unbroken number given to every record the moment it is made. Because the sequence never skips and never repeats, a number that is missing is itself evidence that something was taken out.',
    category: 'How the records work',
    aliases: ['reference number', 'entry number', 'voucher number', 'sequence', 'JE number'],
  },
  {
    key: 'auditTrail',
    simpleTerm: 'Who did what, and when',
    accountingTerm: 'Audit trail',
    explanation:
      'A separate record of every action taken in this product: who took it, at what moment, and from where. It exists so a question about a figure can always be answered with a fact instead of a memory.',
    category: 'How the records work',
    aliases: ['audit trail', 'history', 'activity log', 'who changed this', 'trace'],
  },
  {
    key: 'whoReadsTheBooks',
    simpleTerm: 'Who your records are for',
    accountingTerm: 'Internal and external users',
    explanation:
      'You and anyone helping run the business read them to decide what to do next. Lenders, investors, tax authorities and your accountant read them to decide whether to trust you, which is why the same set of records has to satisfy both audiences.',
    category: 'How the records work',
    aliases: ['users', 'stakeholders', 'lenders', 'investors', 'accountant', 'tax office'],
  },

  {
    key: 'businessEntity',
    simpleTerm: 'The business is its own thing',
    accountingTerm: 'Business entity',
    explanation:
      'The business is treated as separate from you, even where the money and the person are not separate in real life. That is why money you put in or take out has to be recorded as a real event rather than passed over.',
    category: 'The ideas behind the rules',
    aliases: [
      'business entity',
      'separate entity',
      'entity assumption',
      'personal versus business',
    ],
  },
  {
    key: 'gaap',
    simpleTerm: 'The shared rulebook',
    accountingTerm: 'GAAP',
    explanation:
      'An agreed set of rules for preparing figures, so that two businesses’ statements mean the same thing and can be held side by side. Large companies must follow it, and many smaller ones follow it anyway because that is what their accountant and their bank expect to see.',
    category: 'The ideas behind the rules',
    aliases: ['GAAP', 'IFRS', 'standards', 'accounting standards', 'rules'],
  },
  {
    key: 'historicalCost',
    simpleTerm: 'What you actually paid',
    accountingTerm: 'Historical cost',
    explanation:
      'Things are carried at the price you paid for them, not at what they might fetch today. What you paid can be proved from a document, while what something is worth is an opinion, and opinions do not belong in the figures.',
    category: 'The ideas behind the rules',
    aliases: ['historical cost', 'cost basis', 'original cost', 'market value', 'fair value'],
  },
  {
    key: 'materiality',
    simpleTerm: 'Is it big enough to matter',
    accountingTerm: 'Materiality',
    explanation:
      'An error matters when correcting it would change what somebody decides after reading the figures. A rule is worth following when the accuracy it buys is worth more than the effort it costs, which is why chasing a few paisa is not diligence.',
    category: 'The ideas behind the rules',
    aliases: ['materiality', 'material', 'significant', 'rounding', 'cost and benefit'],
  },
  {
    key: 'monetaryUnit',
    simpleTerm: 'Money measured as money',
    accountingTerm: 'Monetary unit assumption',
    explanation:
      'Amounts from different years are added together as though a taka has always been worth the same. It is not strictly true, and restating every figure for changing prices would cost far more than the accuracy it would buy.',
    category: 'The ideas behind the rules',
    aliases: ['monetary unit', 'stable currency', 'inflation', 'measuring stick'],
  },
  {
    key: 'matching',
    simpleTerm: 'Costs sit with the sales they made',
    accountingTerm: 'Matching principle',
    explanation:
      'A cost belongs to the same period as the income it helped produce, whatever month the money moved. Without that rule a business could look excellent one month and hopeless the next on identical trading.',
    category: 'The ideas behind the rules',
    aliases: ['matching', 'matching principle', 'expense recognition', 'cost matching'],
  },
  {
    key: 'reciprocity',
    simpleTerm: 'Your debt is someone else’s asset',
    accountingTerm: 'Reciprocity',
    explanation:
      'The same arrangement appears on two sets of records facing opposite ways: your bank balance is money the bank owes you, and your loan is money the lender counts as theirs. Holding that in mind makes an otherwise strange figure obvious the moment you ask whose side you are reading.',
    category: 'The ideas behind the rules',
    aliases: ['reciprocity', 'two parties', 'mirror', 'other side', 'counterparty'],
  },
] as const;

const BY_KEY = new Map(GLOSSARY.map((entry) => [entry.key, entry]));

export function glossaryEntry(key: string): GlossaryEntry | undefined {
  return BY_KEY.get(key);
}

/**
 * Search across everything a reader might type — including the vocabulary the
 * product itself avoids. Someone who was taught "debtors" has to be able to
 * find "money owed to you", or the glossary fails the one person it is for.
 */
export function searchGlossary(query: string): GlossaryEntry[] {
  const needle = query.trim().toLowerCase();
  if (needle === '') return [...GLOSSARY];
  return GLOSSARY.filter((entry) => {
    const haystack = [
      entry.simpleTerm,
      entry.accountingTerm,
      entry.explanation,
      entry.category,
      ...(entry.aliases ?? []),
    ]
      .join(' ')
      .toLowerCase();
    return haystack.includes(needle);
  });
}

export const GLOSSARY_CATEGORIES: readonly GlossaryCategory[] = [
  'Money and what it is doing',
  'What you own and owe',
  'People you deal with',
  'Selling and spending',
  'Equipment and stock',
  'Reports',
  'Ratios and health checks',
  'Timing',
  'How the records work',
  'The ideas behind the rules',
];
