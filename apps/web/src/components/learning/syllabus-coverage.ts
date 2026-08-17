/**
 * Document 1's concept list, and which glossary entry answers each one.
 *
 * ══════════════════════════════════════════════════════════════════════
 *  Why this file exists
 * ══════════════════════════════════════════════════════════════════════
 *
 * FR-181 asks the glossary to explain the accounting vocabulary a reader
 * meets. The test that was supposed to hold it to that measured the
 * glossary against `TERM_KEYS` — the mode system's own dictionary, which
 * the glossary already satisfied by construction. So the test passed on
 * every run while the glossary covered 43 of Document 1's 200 concepts,
 * and nothing anywhere could see the other 157. A coverage test whose
 * yardstick is the thing being measured is not a coverage test.
 *
 * This is the yardstick, transcribed from
 * `01ACCOUNTINGSYLLABUSANDDOMAINMAP.md` §1's concept tables. Every
 * `AC-nnn` in that document appears here exactly once, with either the
 * glossary key that explains it or a written reason it is deliberately
 * absent. `syllabus-coverage.test.ts` grades the glossary against this
 * list, and — when the source document is present in the working tree —
 * checks this list against the document itself, so neither can drift.
 *
 * ── Many concepts to one entry, on purpose ─────────────────────────────
 *
 * Document 1 splits ideas as finely as an engineering backlog needs.
 * A glossary that mirrored that split one-for-one would give a reader four
 * near-identical cards for one idea. So several concepts legitimately map
 * to a single entry: AC-121 through AC-124 are four facets of what happens
 * when equipment leaves the business, and they are one card.
 *
 * ── `glossaryKey: null` is a decision, not a gap ───────────────────────
 *
 * Seven concepts are left out and each says why in `omittedBecause`. They
 * are all the same kind of thing: notation for a hand-written page, or a
 * rule about how the software addresses its own data. None of them is a
 * word a reader arrives at this product already confused by, which is the
 * only test that matters for a glossary entry.
 *
 * ── Copyright (Document 1 §0.2) ────────────────────────────────────────
 *
 * `concept` is a short identifying label so a failing test is readable.
 * The glossary entries the keys point at are original writing (FR-186) and
 * take nothing from the source book's phrasing, examples or figures.
 */

export interface SyllabusConcept {
  /** The stable identifier from Document 1. Permanent, never reused. */
  id: string;
  /** What the concept is, in a line — enough to make a failure legible. */
  concept: string;
  /** The `GLOSSARY` entry that explains it, or `null` when deliberately
   * left out. */
  glossaryKey: string | null;
  /** Required whenever `glossaryKey` is `null`. The type does not enforce
   * the pairing; `syllabus-coverage.test.ts` does, so an omission can
   * never be added without a stated reason. */
  omittedBecause?: string;
}

export const SYLLABUS_CONCEPTS: readonly SyllabusConcept[] = [
  {
    id: 'AC-001',
    concept:
      'Accounting is the systematic tracking of what a business earns, spends, owns and owes.',
    glossaryKey: 'accounting',
  },
  {
    id: 'AC-002',
    concept:
      'The books, read properly, narrate the business — growth, decline, health, hidden risk.',
    glossaryKey: 'accounting',
  },
  {
    id: 'AC-003',
    concept: 'Business entity — the business is an economic unit distinct from anything else.',
    glossaryKey: 'businessEntity',
  },
  {
    id: 'AC-004',
    concept: 'Accounting period — activity is cut into reportable spans.',
    glossaryKey: 'accountingPeriod',
  },
  {
    id: 'AC-005',
    concept: 'Point-in-time vs. period-of-time reporting (the photograph/video distinction).',
    glossaryKey: 'pointInTimeVsPeriod',
  },
  {
    id: 'AC-006',
    concept: 'Transaction — a recordable economic event.',
    glossaryKey: 'transaction',
  },
  {
    id: 'AC-007',
    concept:
      'Business event vs. accounting entry — the user describes the event; the system produces the entry.',
    glossaryKey: 'recordedEntry',
  },
  {
    id: 'AC-008',
    concept: 'Source document — the receipt, invoice or bill evidencing a transaction.',
    glossaryKey: 'sourceDocument',
  },
  {
    id: 'AC-009',
    concept: 'Internal users of accounting information (owners, managers).',
    glossaryKey: 'whoReadsTheBooks',
  },
  {
    id: 'AC-010',
    concept: 'External users (lenders, investors, tax authorities, accountants).',
    glossaryKey: 'whoReadsTheBooks',
  },
  {
    id: 'AC-011',
    concept:
      'Single-entry bookkeeping — one entry per event; what most people do with a bank register.',
    glossaryKey: 'twoSides',
  },
  {
    id: 'AC-012',
    concept: 'Double-entry bookkeeping — every event recorded in two places.',
    glossaryKey: 'twoSides',
  },
  {
    id: 'AC-013',
    concept: 'Bookkeeping vs. accounting — recording vs. interpreting.',
    glossaryKey: 'bookkeeping',
  },
  {
    id: 'AC-014',
    concept:
      'Cost/benefit — an accounting rule is worth following only if the accuracy gained exceeds the effort.',
    glossaryKey: 'materiality',
  },
  {
    id: 'AC-015',
    concept: "Assets = Liabilities + Owners' Equity, true at every instant, without exception.",
    glossaryKey: 'accountingEquation',
  },
  {
    id: 'AC-016',
    concept:
      "Rearranged form: Assets − Liabilities = Owners' Equity — often the more intuitive reading.",
    glossaryKey: 'accountingEquation',
  },
  {
    id: 'AC-017',
    concept: 'Assets — everything the business owns.',
    glossaryKey: 'assets',
  },
  {
    id: 'AC-018',
    concept: 'Liabilities — everything the business owes to outside parties.',
    glossaryKey: 'liabilities',
  },
  {
    id: 'AC-019',
    concept: "Owners' equity — the owners' residual interest after all debts.",
    glossaryKey: 'equity',
  },
  {
    id: 'AC-020',
    concept: 'Equity is a plug — it is not independently measured; it is what remains.',
    glossaryKey: 'equity',
  },
  {
    id: 'AC-021',
    concept:
      "Reciprocity — one party's liability is another party's asset (a loan; a bank balance).",
    glossaryKey: 'reciprocity',
  },
  {
    id: 'AC-022',
    concept:
      'Equity is the residual, so it changes arithmetically whenever assets and liabilities change by *unequal* amounts.',
    glossaryKey: 'accountingEquation',
  },
  {
    id: 'AC-023',
    concept: 'Account — a named bucket that accumulates one kind of value.',
    glossaryKey: 'chartOfAccounts',
  },
  {
    id: 'AC-024',
    concept: 'Chart of Accounts — the complete account list for one business.',
    glossaryKey: 'chartOfAccounts',
  },
  {
    id: 'AC-025',
    concept: 'Five account types: Asset, Liability, Equity, Revenue, Expense.',
    glossaryKey: 'accountTypes',
  },
  {
    id: 'AC-026',
    concept: 'Account numbering — a numeric scheme grouping accounts by type.',
    glossaryKey: null,
    omittedBecause:
      'DD-01 keeps the four-digit code off every Simple-mode screen, so the numbering scheme is a fact about a thing the reader is never shown. Explaining it here without ever naming it produces copy that helps nobody, and naming it would put the one banned string into the surrounding prose.',
  },
  {
    id: 'AC-027',
    concept: 'Parent accounts and subaccounts — hierarchy for reporting rollup.',
    glossaryKey: 'subCategories',
  },
  {
    id: 'AC-028',
    concept: 'Active vs. inactive accounts — retire without deleting.',
    glossaryKey: 'archiving',
  },
  {
    id: 'AC-029',
    concept: 'Normal balance — the side on which an account type ordinarily carries value.',
    glossaryKey: 'normalSide',
  },
  {
    id: 'AC-030',
    concept:
      "Contra account — an account deliberately carrying the opposite of its section's normal balance, offsetting a companion account.",
    glossaryKey: 'offsettingAccount',
  },
  {
    id: 'AC-031',
    concept:
      'Cash and cash equivalents — bank and cash balances plus near-cash maturing within about three months.',
    glossaryKey: 'moneyAccounts',
  },
  {
    id: 'AC-032',
    concept: 'Accounts Receivable — amounts customers owe for goods or services already delivered.',
    glossaryKey: 'accountsReceivable',
  },
  {
    id: 'AC-033',
    concept: 'Inventory — goods held for sale.',
    glossaryKey: 'inventory',
  },
  {
    id: 'AC-034',
    concept:
      'Property, Plant & Equipment — long-lived physical assets not readily converted to cash.',
    glossaryKey: 'fixedAssets',
  },
  {
    id: 'AC-035',
    concept: 'Accounts Payable — amounts owed to suppliers for goods or services already received.',
    glossaryKey: 'accountsPayable',
  },
  {
    id: 'AC-036',
    concept: 'Notes Payable — contractual borrowings from lenders.',
    glossaryKey: 'loan',
  },
  {
    id: 'AC-037',
    concept:
      'Contributed capital — amounts the owners put in (common stock in a corporation; owner capital otherwise).',
    glossaryKey: 'ownerCapital',
  },
  {
    id: 'AC-038',
    concept: 'Retained earnings — cumulative undistributed profit across the life of the business.',
    glossaryKey: 'retainedEarnings',
  },
  {
    id: 'AC-039',
    concept:
      'Semantic account roles — the engine addresses accounts by role (AR, AP, INVENTORY, COGS, RETAINED_EARNINGS, INCOME_SUMMARY, TAX_PAYABLE, ACCUM_DEPRECIATION…), never by hard-coded number. Roles are jurisdiction-neutral: `TAX_PAYABLE`, never `VAT_PAYABLE`.',
    glossaryKey: null,
    omittedBecause:
      'How the engine addresses an account internally, so that renumbering the chart cannot silently change what a report means. It is a rule about the code, not a word a reader ever meets.',
  },
  {
    id: 'AC-040',
    concept:
      'Every transaction is recorded with at least two entries, keeping the accounting equation intact.',
    glossaryKey: 'twoSides',
  },
  {
    id: 'AC-041',
    concept: 'Debit — the left-hand half of an entry. Not "decrease".',
    glossaryKey: 'twoSides',
  },
  {
    id: 'AC-042',
    concept: 'Credit — the right-hand half. Not "increase".',
    glossaryKey: 'twoSides',
  },
  {
    id: 'AC-043',
    concept:
      'Debit increases assets and expenses; debit decreases liabilities, equity and revenue.',
    glossaryKey: 'normalSide',
  },
  {
    id: 'AC-044',
    concept:
      'Credit increases liabilities, equity and revenue; credit decreases assets and expenses.',
    glossaryKey: 'normalSide',
  },
  {
    id: 'AC-045',
    concept: 'Mnemonic: debit = left side of the equation, credit = right side.',
    glossaryKey: null,
    omittedBecause:
      'A memory aid for remembering which of two words goes on which side. Simple mode never uses either word, so the aid has nothing to attach to; a reader who wants the words themselves has the entry that names them.',
  },
  {
    id: 'AC-046',
    concept: 'Revenue is credited because revenue increases equity.',
    glossaryKey: 'normalSide',
  },
  {
    id: 'AC-047',
    concept: 'Expense is debited because expense decreases equity.',
    glossaryKey: 'normalSide',
  },
  {
    id: 'AC-048',
    concept: 'Total debits must equal total credits within every entry.',
    glossaryKey: 'twoSides',
  },
  {
    id: 'AC-049',
    concept:
      'A transaction may affect only one side of the equation (asset↔asset) with net zero change.',
    glossaryKey: 'accountingEquation',
  },
  {
    id: 'AC-050',
    concept: 'A transaction may increase both sides simultaneously (asset acquired with debt).',
    glossaryKey: 'accountingEquation',
  },
  {
    id: 'AC-051',
    concept:
      'One economic event may require more than one journal entry (e.g. a sale of goods: the revenue entry and the cost entry).',
    glossaryKey: 'transaction',
  },
  {
    id: 'AC-052',
    concept:
      'Journal entry presentation convention: debit line first, credit line indented beneath.',
    glossaryKey: null,
    omittedBecause:
      'The layout convention for writing an entry out by hand — one side first, the other indented beneath. This product renders records as a table with named columns, so there is no indentation for the reader to interpret.',
  },
  {
    id: 'AC-053',
    concept: 'Notation: DR / CR abbreviations, frequently omitted in favour of indentation alone.',
    glossaryKey: null,
    omittedBecause:
      'The two-letter abbreviations, and the convention of leaving them out. Both are notation for a paper page; nothing in this product prints them.',
  },
  {
    id: 'AC-054',
    concept:
      'Abnormal balance — an account carrying the side opposite its normal balance, which is a signal, not necessarily an error.',
    glossaryKey: 'normalSide',
  },
  {
    id: 'AC-055',
    concept:
      'Inference of treatment from intent — the software derives debits and credits from the described business action.',
    glossaryKey: 'recordedEntry',
  },
  {
    id: 'AC-056',
    concept: 'Journal entry — the paired debit(s) and credit(s) recording one event.',
    glossaryKey: 'recordedEntry',
  },
  {
    id: 'AC-057',
    concept: 'Entry date — the date the event is economically effective.',
    glossaryKey: 'entryDate',
  },
  {
    id: 'AC-058',
    concept: 'Entry description / memo — why this entry exists.',
    glossaryKey: 'recordedEntry',
  },
  {
    id: 'AC-059',
    concept: 'Reference number — a durable, gap-free identifier for the entry.',
    glossaryKey: 'referenceNumber',
  },
  {
    id: 'AC-060',
    concept: 'Entry line — one account, one direction, one amount.',
    glossaryKey: null,
    omittedBecause:
      'One line of one record. It is a structural part of something the reader meets whole, and naming it separately would define a component of a thing rather than a thing.',
  },
  {
    id: 'AC-061',
    concept:
      'Supporting information — attachments, links to the customer/vendor/item, tags, dimensions.',
    glossaryKey: 'sourceDocument',
  },
  {
    id: 'AC-062',
    concept: 'Compound entry — more than two lines in a single balanced entry.',
    glossaryKey: null,
    omittedBecause:
      'A record with more than two lines in it. The reader meets the record, not its line count, and this product builds whatever shape an event needs without asking.',
  },
  {
    id: 'AC-063',
    concept: 'Immutability — a posted entry is never edited or deleted.',
    glossaryKey: 'recordedEntry',
  },
  {
    id: 'AC-064',
    concept:
      'Reversal — the correction mechanism: post an equal, opposite entry rather than altering history.',
    glossaryKey: 'reversal',
  },
  {
    id: 'AC-065',
    concept: 'Deletion controls — nothing is destroyed; records are archived and remain auditable.',
    glossaryKey: 'archiving',
  },
  {
    id: 'AC-066',
    concept: 'Audit history — who did what, when, from what device, with what evidence.',
    glossaryKey: 'auditTrail',
  },
  {
    id: 'AC-067',
    concept:
      "General ledger — the complete collection of a business's journal entries; the source of every statement.",
    glossaryKey: 'theRecordBook',
  },
  {
    id: 'AC-068',
    concept: 'The ledger is the most important financial record a business has.',
    glossaryKey: 'theRecordBook',
  },
  {
    id: 'AC-069',
    concept: 'T-account — the single-account view showing debits left, credits right.',
    glossaryKey: 'singleCategoryView',
  },
  {
    id: 'AC-070',
    concept: "Opening balance — the account's balance carried into the period.",
    glossaryKey: 'openingBalance',
  },
  {
    id: 'AC-071',
    concept: 'Closing balance — the balance at period end.',
    glossaryKey: 'closingBalance',
  },
  {
    id: 'AC-072',
    concept: 'Running balance — the balance after each successive entry.',
    glossaryKey: 'runningBalance',
  },
  {
    id: 'AC-073',
    concept: 'Account movement for a period — total debits and total credits within a date range.',
    glossaryKey: 'runningBalance',
  },
  {
    id: 'AC-074',
    concept: 'Balances are derived, never stored — recomputed from the ledger on every read.',
    glossaryKey: 'theRecordBook',
  },
  {
    id: 'AC-075',
    concept: "Trial balance — a list of every ledger account's balance at a point in time.",
    glossaryKey: 'trialBalance',
  },
  {
    id: 'AC-076',
    concept: 'Its purpose is to confirm total debits equal total credits.',
    glossaryKey: 'trialBalance',
  },
  {
    id: 'AC-077',
    concept: 'It is prepared before the primary financial statements.',
    glossaryKey: 'trialBalance',
  },
  {
    id: 'AC-078',
    concept:
      'It is an imperfect check — it cannot detect an entry posted to the wrong account, a wholly omitted entry, or a duplicated entry, because none of those unbalance it.',
    glossaryKey: 'trialBalance',
  },
  {
    id: 'AC-079',
    concept: 'Adjusted trial balance — the trial balance after adjusting entries are posted.',
    glossaryKey: 'adjustingEntries',
  },
  {
    id: 'AC-080',
    concept:
      'Cash method — revenue recorded when money is received; expense recorded when money is paid.',
    glossaryKey: 'cashBasis',
  },
  {
    id: 'AC-081',
    concept: 'The cash method is straightforward and intuitive.',
    glossaryKey: 'cashBasis',
  },
  {
    id: 'AC-082',
    concept:
      'Its flaw: it distorts economic reality when cash timing diverges from activity timing (a prepaid quarter makes one month look terrible and two look great).',
    glossaryKey: 'cashBasis',
  },
  {
    id: 'AC-083',
    concept:
      'Accrual method — revenue recorded when earned, expense recorded when incurred, regardless of cash.',
    glossaryKey: 'accrualBasis',
  },
  {
    id: 'AC-084',
    concept: 'Accrual is required for GAAP conformity.',
    glossaryKey: 'accrualBasis',
  },
  {
    id: 'AC-085',
    concept:
      'Accounts Receivable exists because of accrual — it is the bookkeeping consequence of earning before collecting.',
    glossaryKey: 'accountsReceivable',
  },
  {
    id: 'AC-086',
    concept: 'Accounts Payable exists because of accrual, symmetrically.',
    glossaryKey: 'accountsPayable',
  },
  {
    id: 'AC-087',
    concept: 'Accrued expense — an expense recognized before it is paid; creates a payable.',
    glossaryKey: 'accruedExpenses',
  },
  {
    id: 'AC-088',
    concept: 'Accrued revenue — revenue earned before it is billed or collected.',
    glossaryKey: 'accruedRevenue',
  },
  {
    id: 'AC-089',
    concept: 'Interest accrues over the life of a loan, not all at repayment.',
    glossaryKey: 'interest',
  },
  {
    id: 'AC-090',
    concept:
      'Prepaid expense — cash paid before benefit received; an *asset* that is consumed into expense over time.',
    glossaryKey: 'prepaidExpenses',
  },
  {
    id: 'AC-091',
    concept:
      'Unearned (deferred) revenue — cash received before delivery; a *liability* recognized into revenue as delivered.',
    glossaryKey: 'deferredRevenue',
  },
  {
    id: 'AC-092',
    concept: 'Prepaid and unearned are mirror images across two parties in the same arrangement.',
    glossaryKey: 'prepaidExpenses',
  },
  {
    id: 'AC-093',
    concept:
      'A payable created by an accrual nets to zero once settled; its only job is to make the period-end statements truthful.',
    glossaryKey: 'accruedExpenses',
  },
  {
    id: 'AC-094',
    concept:
      "GAAP — the framework of accounting rules under which statements are prepared, so that different companies' statements are comparable.",
    glossaryKey: 'gaap',
  },
  {
    id: 'AC-095',
    concept:
      'Publicly traded companies must follow GAAP; many private companies follow it voluntarily because that is how accountants are trained.',
    glossaryKey: 'gaap',
  },
  {
    id: 'AC-096',
    concept: 'Government entities follow a separate GAAP framework producing different statements.',
    glossaryKey: 'gaap',
  },
  {
    id: 'AC-097',
    concept:
      'Historical cost — assets are carried at what was paid, because it is objective; market value is not used.',
    glossaryKey: 'historicalCost',
  },
  {
    id: 'AC-098',
    concept: "Materiality — an error matters if correcting it would change a reader's decision.",
    glossaryKey: 'materiality',
  },
  {
    id: 'AC-099',
    concept:
      'Monetary unit assumption — currency is treated as a stable measuring stick, inflation notwithstanding, because adjusting would cost more than it is worth.',
    glossaryKey: 'monetaryUnit',
  },
  {
    id: 'AC-100',
    concept:
      'Entity assumption — the business is separate from its owners; owner↔business money movements must be recorded as real transactions.',
    glossaryKey: 'businessEntity',
  },
  {
    id: 'AC-101',
    concept:
      'Matching principle — expenses are recorded in the same period as the revenue they helped produce.',
    glossaryKey: 'matching',
  },
  {
    id: 'AC-102',
    concept:
      'Matching is why a multi-period asset is spread over its life rather than expensed at once.',
    glossaryKey: 'matching',
  },
  {
    id: 'AC-103',
    concept: 'Customer record — the party who owes the business money.',
    glossaryKey: 'client',
  },
  {
    id: 'AC-104',
    concept: 'Credit sale — goods or services delivered now, paid later.',
    glossaryKey: 'creditSale',
  },
  {
    id: 'AC-105',
    concept: 'Invoice — the document that bills a customer and creates the receivable.',
    glossaryKey: 'invoice',
  },
  {
    id: 'AC-106',
    concept:
      'Customer payment — collection reduces the receivable and increases cash; it is not new revenue.',
    glossaryKey: 'customerReceipt',
  },
  {
    id: 'AC-107',
    concept: 'Outstanding balance — what a customer still owes.',
    glossaryKey: 'accountsReceivable',
  },
  {
    id: 'AC-108',
    concept: 'Aging — bucketing receivables (and payables) by how overdue they are.',
    glossaryKey: 'aging',
  },
  {
    id: 'AC-109',
    concept: 'Bad debt — a receivable judged uncollectible and written off.',
    glossaryKey: 'badDebt',
  },
  {
    id: 'AC-110',
    concept: 'Vendor record and bill — the payable mirror of customer and invoice.',
    glossaryKey: 'vendor',
  },
  {
    id: 'AC-111',
    concept:
      'Vendor payment — settling a bill reduces the payable and cash; it is not a new expense.',
    glossaryKey: 'supplierPayment',
  },
  {
    id: 'AC-112',
    concept: 'An asset expected to last beyond one year is capitalized, not expensed.',
    glossaryKey: 'fixedAssets',
  },
  {
    id: 'AC-113',
    concept: "Depreciation — spreading an asset's cost across the periods that benefit from it.",
    glossaryKey: 'depreciation',
  },
  {
    id: 'AC-114',
    concept: 'Straight-line depreciation — equal expense each period across the useful life.',
    glossaryKey: 'straightLine',
  },
  {
    id: 'AC-115',
    concept: 'Useful life — how long the asset is expected to serve the business.',
    glossaryKey: 'usefulLife',
  },
  {
    id: 'AC-116',
    concept: 'Salvage (residual) value — expected worth at the end of the planned holding period.',
    glossaryKey: 'salvageValue',
  },
  {
    id: 'AC-117',
    concept: 'Depreciable cost = cost − salvage value.',
    glossaryKey: 'salvageValue',
  },
  {
    id: 'AC-118',
    concept:
      'Accumulated Depreciation — a contra-asset account accumulating all depreciation charged against an asset.',
    glossaryKey: 'accumulatedDepreciation',
  },
  {
    id: 'AC-119',
    concept:
      'Depreciation is credited to Accumulated Depreciation, never directly to the asset, so that original cost and total depreciation both stay visible.',
    glossaryKey: 'accumulatedDepreciation',
  },
  {
    id: 'AC-120',
    concept: 'Net book value = cost − accumulated depreciation.',
    glossaryKey: 'netBookValue',
  },
  {
    id: 'AC-121',
    concept:
      "On disposal, the asset's cost and its accumulated depreciation are both removed from the books.",
    glossaryKey: 'disposal',
  },
  {
    id: 'AC-122',
    concept:
      'Gain on sale — proceeds exceed net book value; behaves like revenue (credit balance, increases equity).',
    glossaryKey: 'disposal',
  },
  {
    id: 'AC-123',
    concept:
      'Loss on sale — proceeds fall short of net book value; behaves like an expense (debit balance, decreases equity).',
    glossaryKey: 'disposal',
  },
  {
    id: 'AC-124',
    concept:
      'Determining gain vs. loss is mechanical: whichever side is needed to make the disposal entry balance.',
    glossaryKey: 'disposal',
  },
  {
    id: 'AC-125',
    concept:
      'Double declining balance — apply twice the straight-line rate to the *remaining* book value each period, with a final-period true-up so book value lands exactly on salvage.',
    glossaryKey: 'decliningBalance',
  },
  {
    id: 'AC-126',
    concept:
      'Units of production — depreciate by usage rather than by time: cost per unit × units produced in the period.',
    glossaryKey: 'unitsOfProduction',
  },
  {
    id: 'AC-127',
    concept:
      'Intangible asset — a real, identifiable asset that is not a physical object (patents, copyrights, trademarks).',
    glossaryKey: 'intangibleAsset',
  },
  {
    id: 'AC-128',
    concept: 'Amortization — the intangible analogue of depreciation.',
    glossaryKey: 'amortisation',
  },
  {
    id: 'AC-129',
    concept: 'Intangibles are generally amortized straight-line.',
    glossaryKey: 'amortisation',
  },
  {
    id: 'AC-130',
    concept: 'Legal life vs. expected useful life — amortize over the *shorter* of the two.',
    glossaryKey: 'usefulLife',
  },
  {
    id: 'AC-131',
    concept: 'Accumulated Amortization — the contra account mirroring Accumulated Depreciation.',
    glossaryKey: 'amortisation',
  },
  {
    id: 'AC-132',
    concept: 'Inventory — goods held for sale, carried as an asset until sold.',
    glossaryKey: 'inventory',
  },
  {
    id: 'AC-133',
    concept:
      'Cost of Goods Sold — what the business paid for the goods it actually sold in the period.',
    glossaryKey: 'costOfGoodsSold',
  },
  {
    id: 'AC-134',
    concept: 'Gross Profit = Revenue − COGS.',
    glossaryKey: 'grossProfit',
  },
  {
    id: 'AC-135',
    concept: 'A service business with no goods has no COGS; its gross profit equals its revenue.',
    glossaryKey: 'costOfGoodsSold',
  },
  {
    id: 'AC-136',
    concept:
      'Perpetual inventory — quantity and cost updated continuously, item by item, at every purchase and sale.',
    glossaryKey: 'perpetualInventory',
  },
  {
    id: 'AC-137',
    concept:
      "Perpetual's advantages: you always know what you hold, and COGS is precise (it is the literal sum of the costs of the items sold).",
    glossaryKey: 'perpetualInventory',
  },
  {
    id: 'AC-138',
    concept: "Perpetual's disadvantage: it costs more to operate.",
    glossaryKey: 'perpetualInventory',
  },
  {
    id: 'AC-139',
    concept:
      'Periodic inventory — counted at intervals; between counts, the on-hand figure is unknown.',
    glossaryKey: 'periodicInventory',
  },
  {
    id: 'AC-140',
    concept:
      "Periodic's second drawback: no item-level tracking, so a cost-flow assumption is unavoidable.",
    glossaryKey: 'periodicInventory',
  },
  {
    id: 'AC-141',
    concept: 'Periodic COGS = Beginning Inventory + Purchases − Ending Inventory.',
    glossaryKey: 'periodicInventory',
  },
  {
    id: 'AC-142',
    concept:
      'Goods Available for Sale = Beginning Inventory + Purchases — the intermediate term that makes the equation legible.',
    glossaryKey: 'periodicInventory',
  },
  {
    id: 'AC-143',
    concept:
      'The periodic equation silently absorbs shrinkage: theft and loss are indistinguishable from sales, because missing goods are assumed sold.',
    glossaryKey: 'stockLoss',
  },
  {
    id: 'AC-144',
    concept: 'FIFO — assume the oldest units are sold first.',
    glossaryKey: 'fifo',
  },
  {
    id: 'AC-145',
    concept: 'LIFO — assume the newest units are sold first.',
    glossaryKey: 'lifo',
  },
  {
    id: 'AC-146',
    concept:
      'Average cost — one average cost per unit for the period, applied to both COGS and ending inventory. Average cost/unit = Cost of Goods Available for Sale ÷ Units Available for Sale.',
    glossaryKey: 'weightedAverageCost',
  },
  {
    id: 'AC-147',
    concept:
      'The chosen method changes both COGS and the ending inventory balance — the same physical facts produce different reported profit and different reported assets.',
    glossaryKey: 'fifo',
  },
  {
    id: 'AC-148',
    concept:
      'Balance Sheet — financial position at a single point in time; a formal presentation of the accounting equation.',
    glossaryKey: 'balanceSheet',
  },
  {
    id: 'AC-149',
    concept:
      "Its three sections are Assets, Liabilities, and Owners' Equity, and the two sides must agree.",
    glossaryKey: 'balanceSheet',
  },
  {
    id: 'AC-150',
    concept:
      'Current asset — expected to convert to cash within twelve months (typically cash, receivables, inventory).',
    glossaryKey: 'currentAsset',
  },
  {
    id: 'AC-151',
    concept: 'Non-current (long-term) asset — everything else, by default.',
    glossaryKey: 'currentAsset',
  },
  {
    id: 'AC-152',
    concept: 'Current liability — due within twelve months (typically payables).',
    glossaryKey: 'currentLiability',
  },
  {
    id: 'AC-153',
    concept: 'Long-term liability — everything else.',
    glossaryKey: 'currentLiability',
  },
  {
    id: 'AC-154',
    concept:
      'A term loan is split: the next twelve months of principal is a current liability, the remainder long-term.',
    glossaryKey: 'loan',
  },
  {
    id: 'AC-155',
    concept: 'Comparative (two-period) balance sheets let a reader see how position changed.',
    glossaryKey: 'comparativeFigures',
  },
  {
    id: 'AC-156',
    concept:
      'Reading the movement: rising assets with falling debt is healthy; a sharp rise in receivables may mean either collection trouble or simply more sales — the statement alone does not say which.',
    glossaryKey: 'comparativeFigures',
  },
  {
    id: 'AC-157',
    concept: 'Income Statement (P&L) — performance across a period of time.',
    glossaryKey: 'incomeStatement',
  },
  {
    id: 'AC-158',
    concept:
      'Structure: Revenue, then Cost of Goods Sold, then Gross Profit, then expenses, then Net Income.',
    glossaryKey: 'incomeStatement',
  },
  {
    id: 'AC-159',
    concept: 'Operating expenses — costs of normal operations, expected to recur.',
    glossaryKey: 'operatingExpenses',
  },
  {
    id: 'AC-160',
    concept: 'Operating Income = Gross Profit − Operating Expenses.',
    glossaryKey: 'operatingProfit',
  },
  {
    id: 'AC-161',
    concept:
      'Non-operating items — unrelated to normal operations and unlikely to recur (a lawsuit settlement is the classic case).',
    glossaryKey: 'otherIncomeAndCosts',
  },
  {
    id: 'AC-162',
    concept: 'Net Income = Operating Income + Other Income − Other Expenses − Income Tax Expense.',
    glossaryKey: 'netIncome',
  },
  {
    id: 'AC-163',
    concept:
      'Operating income is arguably the better predictor of future performance — which is precisely why the classification is open to manipulation, and why which figure is "better" is genuinely debated.',
    glossaryKey: 'operatingProfit',
  },
  {
    id: 'AC-164',
    concept:
      'Statement of Retained Earnings — the roll-forward: Beginning Retained Earnings + Net Income − Distributions = Ending Retained Earnings.',
    glossaryKey: 'retainedEarningsStatement',
  },
  {
    id: 'AC-165',
    concept:
      'It is the bridge between the Income Statement and the Balance Sheet: it consumes net income and produces the equity figure the Balance Sheet needs.',
    glossaryKey: 'retainedEarningsStatement',
  },
  {
    id: 'AC-166',
    concept:
      'Distributions to owners are not an expense — they are a distribution of profit, so they never appear on the Income Statement. And retained earnings is not cash: undistributed profit is usually already reinvested in inventory or equipment.',
    glossaryKey: 'drawings',
  },
  {
    id: 'AC-167a',
    concept: 'Cash Flow Statement — cash inflows and outflows over a period.',
    glossaryKey: 'cashFlowStatement',
  },
  {
    id: 'AC-167b',
    concept:
      'It differs from the Income Statement in timing — a September sale collected in October is September revenue but October cash.',
    glossaryKey: 'cashFlowStatement',
  },
  {
    id: 'AC-167c',
    concept:
      'It also differs in coverage — it includes transactions the Income Statement never sees, such as loan proceeds and owner distributions.',
    glossaryKey: 'cashFlowStatement',
  },
  {
    id: 'AC-167d',
    concept:
      'Operating activities — cash from normal operations: collections from customers, payments to suppliers and employees, tax payments.',
    glossaryKey: 'cashFlowSections',
  },
  {
    id: 'AC-167e',
    concept: 'Investing activities — buying and selling long-term assets and financial securities.',
    glossaryKey: 'cashFlowSections',
  },
  {
    id: 'AC-167f',
    concept:
      'Financing activities — transactions with owners and lenders: capital raised, loans drawn and repaid, distributions paid.',
    glossaryKey: 'cashFlowSections',
  },
  {
    id: 'AC-167g',
    concept: 'Net change in cash, plus beginning and ending cash, closes the statement.',
    glossaryKey: 'cashFlowSections',
  },
  {
    id: 'AC-167h',
    concept:
      'Direct presentation — actual cash receipt and payment categories, which is the form the source uses.',
    glossaryKey: 'directAndIndirect',
  },
  {
    id: 'AC-167i',
    concept:
      'Indirect presentation — start from net income and adjust for non-cash items and working-capital changes.',
    glossaryKey: 'directAndIndirect',
  },
  {
    id: 'AC-190',
    concept:
      "Income tax expense — the period's tax charge, shown after other income and expenses, before net income. Income taxes paid are an *operating* cash flow.",
    glossaryKey: 'incomeTax',
  },
  {
    id: 'AC-191',
    concept: 'Income tax payable — tax charged but not yet remitted; a current liability.',
    glossaryKey: 'incomeTax',
  },
  {
    id: 'AC-168',
    concept: 'Current Ratio',
    glossaryKey: 'currentRatio',
  },
  {
    id: 'AC-169',
    concept: 'Quick Ratio',
    glossaryKey: 'quickRatio',
  },
  {
    id: 'AC-170',
    concept: 'Return on Assets',
    glossaryKey: 'returnOnAssets',
  },
  {
    id: 'AC-171',
    concept: 'Return on Equity',
    glossaryKey: 'returnOnEquity',
  },
  {
    id: 'AC-172',
    concept: 'Gross Profit Margin',
    glossaryKey: 'grossProfitMargin',
  },
  {
    id: 'AC-173',
    concept: 'Debt Ratio',
    glossaryKey: 'debtRatio',
  },
  {
    id: 'AC-174',
    concept: 'Debt-to-Equity Ratio',
    glossaryKey: 'debtToEquity',
  },
  {
    id: 'AC-175',
    concept: 'The leverage trade-off (not a ratio — a relationship the product must explain)',
    glossaryKey: 'leverage',
  },
  {
    id: 'AC-176',
    concept: 'Average Inventory (input formula)',
    glossaryKey: 'inventoryTurnover',
  },
  {
    id: 'AC-177',
    concept: 'Inventory Turnover',
    glossaryKey: 'inventoryTurnover',
  },
  {
    id: 'AC-178',
    concept: 'Inventory Period',
    glossaryKey: 'inventoryTurnover',
  },
  {
    id: 'AC-179',
    concept: 'Receivables Turnover',
    glossaryKey: 'receivablesTurnover',
  },
  {
    id: 'AC-180a',
    concept: 'Average Collection Period',
    glossaryKey: 'receivablesTurnover',
  },
  {
    id: 'AC-180b',
    concept:
      'Temporary accounts — revenue, expense and distribution accounts, which measure one period only and must start each period at zero.',
    glossaryKey: 'temporaryCategories',
  },
  {
    id: 'AC-181',
    concept:
      'Permanent accounts — assets, liabilities and equity, whose balances carry forward indefinitely.',
    glossaryKey: 'temporaryCategories',
  },
  {
    id: 'AC-182',
    concept: 'Closing the books — zeroing the temporary accounts into equity at period end.',
    glossaryKey: 'periodClose',
  },
  {
    id: 'AC-183',
    concept:
      'Income Summary — the clearing account revenue and expense are closed into before the net lands in retained earnings.',
    glossaryKey: 'incomeSummary',
  },
  {
    id: 'AC-184',
    concept:
      'Closing sequence: revenue → Income Summary; expenses → Income Summary; Income Summary → Retained Earnings; distributions → Retained Earnings.',
    glossaryKey: 'periodClose',
  },
  {
    id: 'AC-185',
    concept:
      'Net income flows into equity — the arithmetic bridge of AC-164/165, made real by the close.',
    glossaryKey: 'retainedEarningsStatement',
  },
  {
    id: 'AC-186',
    concept:
      'Adjusting entries precede closing — accruals, prepaid releases, deferred-revenue recognition, depreciation, amortization, and inventory adjustment all land before the books close.',
    glossaryKey: 'adjustingEntries',
  },
  {
    id: 'AC-187',
    concept:
      'Period locking — a closed period rejects new postings, so published statements stay reproducible.',
    glossaryKey: 'periodClose',
  },
  {
    id: 'AC-188',
    concept:
      'Prior-period adjustment — a correction discovered after a lock posts in the current open period, cross-referenced to the original, rather than reopening history.',
    glossaryKey: 'priorPeriodCorrection',
  },
  {
    id: 'AC-189',
    concept:
      'Opening balances — a business migrating in starts with a balanced opening entry, not with zero.',
    glossaryKey: 'openingBalance',
  },
];

/** Every concept an entry is expected to answer. */
export function coveredConcepts(): SyllabusConcept[] {
  return SYLLABUS_CONCEPTS.filter((concept) => concept.glossaryKey !== null);
}

/** Every concept deliberately left out, each with its reason. */
export function omittedConcepts(): SyllabusConcept[] {
  return SYLLABUS_CONCEPTS.filter((concept) => concept.glossaryKey === null);
}
