import type {
  AccountRole,
  AccountType,
  CashFlowClass,
  EquitySubtype,
  IncomeStatementClass,
  LiquidityClass,
} from '@prisma/client';

/**
 * ═══════════════════════════════════════════════════════════════════════
 *  The shipped Chart of Accounts, as DATA
 * ═══════════════════════════════════════════════════════════════════════
 *
 * Lifted out of `seed.ts` so that something other than the seed can read
 * it. `seed.ts` runs `main()` at module scope — it is a CLI, not a library
 * — so importing it from a test starts a seed run, which is why the chart
 * had to move rather than simply be exported.
 *
 * ── Why that mattered enough to move five hundred lines ────────────────
 *
 * `test/api/api-integration.test.ts` asserted the chart's size as a
 * LITERAL, with a running arithmetic comment beside it explaining how the
 * number was arrived at. That number has now been wrong twice in one day —
 * once when M12/M13 added four accounts and once when M10/M11 added five —
 * and each time the failure named a count rather than the thing that
 * changed. It is the same defect as the verification engine's header
 * comment that said "eight" while seven checks ran: a number restated in a
 * second place is a number that will disagree with the first.
 *
 * So the count is now DERIVED, here, from the list the seed actually
 * writes. Adding an account is one edit, in one place, and nothing else
 * has to be remembered.
 */
export interface AccountSeed {
  code: string;
  name: string;
  type: AccountType;
  equitySubtype?: EquitySubtype;
  founderName?: string;

  /// The semantic role the engine resolves this account by (AC-039,
  /// TR-COA-01). Present only on accounts the ENGINE must find for itself;
  /// a user-facing revenue or expense CATEGORY deliberately has none.
  ///
  /// This must stay in step with the backfill in
  /// prisma/migrations/20260817052708_semantic_account_roles/migration.sql.
  /// That migration binds roles on a database that ALREADY has a chart; this
  /// list binds them on a chart being created for the first time. Both are
  /// needed and neither substitutes for the other — a fresh install seeded
  /// without roles would have an engine that cannot resolve a single
  /// account, and every posting path would fail at once.
  systemRole?: AccountRole;
  liquidityClass?: LiquidityClass;
  incomeStatementClass?: IncomeStatementClass;
  cashFlowClass?: CashFlowClass;

  /// Deliberately carries the opposite of its section's normal balance and
  /// is netted against `contraOfCode` on statements (AC-030). Accumulated
  /// Depreciation is the archetype.
  isContra?: boolean;
  /// The account this one is netted AGAINST, by code. Resolved to an id in
  /// a second pass, after every account exists.
  contraOfCode?: string;
}

export const NON_FOUNDER_ACCOUNTS: AccountSeed[] = [
  // 1000 ASSETS
  {
    code: '1100',
    name: 'Bank Account(s)',
    type: 'ASSET',
    systemRole: 'BANK',
    liquidityClass: 'CURRENT',
  },
  {
    code: '1120',
    name: 'Mobile Wallet (bKash/Nagad)',
    type: 'ASSET',
    systemRole: 'MOBILE_WALLET',
    liquidityClass: 'CURRENT',
  },
  {
    code: '1150',
    name: 'Cash on Hand',
    type: 'ASSET',
    systemRole: 'CASH',
    liquidityClass: 'CURRENT',
  },
  {
    code: '1200',
    name: 'Accounts Receivable (Client Due)',
    type: 'ASSET',
    systemRole: 'ACCOUNTS_RECEIVABLE',
    liquidityClass: 'CURRENT',
    cashFlowClass: 'OPERATING',
  },
  {
    code: '1250',
    name: 'Due from Founders (Founder Loans)',
    type: 'ASSET',
    systemRole: 'DUE_FROM_OWNERS',
    liquidityClass: 'CURRENT',
    cashFlowClass: 'FINANCING',
  },
  {
    code: '1300',
    name: 'Prepayments',
    type: 'ASSET',
    systemRole: 'PREPAID_EXPENSE',
    liquidityClass: 'CURRENT',
    cashFlowClass: 'OPERATING',
  },
  // Goods held for sale, carried as an asset until they are sold (AC-132).
  // CURRENT because stock is expected to convert to cash inside twelve
  // months, and OPERATING because a movement in stock is a working-capital
  // movement on the indirect Cash Flow Statement — never INVESTING, which
  // is where equipment goes.
  {
    code: '1350',
    name: 'Inventory',
    type: 'ASSET',
    systemRole: 'INVENTORY',
    liquidityClass: 'CURRENT',
    cashFlowClass: 'OPERATING',
  },
  // Revenue earned but not yet billed (AC-088) — the asset side of an accrual.
  {
    code: '1400',
    name: 'Accrued Revenue',
    type: 'ASSET',
    systemRole: 'ACCRUED_REVENUE',
    liquidityClass: 'CURRENT',
    cashFlowClass: 'OPERATING',
  },
  {
    code: '1500',
    name: 'Fixed Assets',
    type: 'ASSET',
    systemRole: 'FIXED_ASSET',
    liquidityClass: 'NON_CURRENT',
    cashFlowClass: 'INVESTING',
  },
  // Depreciation (M12) and intangibles (M13). Both accumulated accounts are
  // ASSET-typed CONTRA accounts — credit-normal, netted against 1500 and
  // 1600 on the Balance Sheet. `Account.isContra`'s own doc comment names
  // Accumulated Depreciation as the archetype of the concept.
  //
  // `isContra` is set here rather than left to the migration because a
  // database seeded from scratch never runs that backfill (the same reason
  // every other role appears in both places), and a contra account that
  // does not know it is one is added to fixed assets instead of subtracted
  // from them.
  {
    code: '1550',
    name: 'Accumulated Depreciation',
    type: 'ASSET',
    systemRole: 'ACCUMULATED_DEPRECIATION',
    liquidityClass: 'NON_CURRENT',
    cashFlowClass: 'INVESTING',
    isContra: true,
    contraOfCode: '1500',
  },
  {
    code: '1600',
    name: 'Intangible Assets',
    type: 'ASSET',
    systemRole: 'INTANGIBLE_ASSET',
    liquidityClass: 'NON_CURRENT',
    cashFlowClass: 'INVESTING',
  },
  {
    code: '1650',
    name: 'Accumulated Amortization',
    type: 'ASSET',
    systemRole: 'ACCUMULATED_AMORTIZATION',
    liquidityClass: 'NON_CURRENT',
    cashFlowClass: 'INVESTING',
    isContra: true,
    contraOfCode: '1600',
  },

  // 2000 LIABILITIES
  {
    code: '2100',
    name: 'Accounts Payable (Vendor Due)',
    type: 'LIABILITY',
    systemRole: 'ACCOUNTS_PAYABLE',
    liquidityClass: 'CURRENT',
    cashFlowClass: 'OPERATING',
  },
  {
    code: '2200',
    name: 'Deferred Revenue',
    type: 'LIABILITY',
    systemRole: 'UNEARNED_REVENUE',
    liquidityClass: 'CURRENT',
    cashFlowClass: 'OPERATING',
  },
  {
    code: '2300',
    name: 'VAT Payable',
    type: 'LIABILITY',
    systemRole: 'TAX_PAYABLE',
    liquidityClass: 'CURRENT',
    cashFlowClass: 'OPERATING',
  },
  {
    code: '2400',
    name: 'Corporate Tax Provision',
    type: 'LIABILITY',
    liquidityClass: 'CURRENT',
    cashFlowClass: 'OPERATING',
  },
  // Money Deposit "Add Money" (founder direction 2026-08-12) — a founder
  // lending money TO the business, the opposite direction of 1250 "Due
  // from Founders" (the business lending to a founder).
  {
    code: '2500',
    name: 'Loans from Founders',
    type: 'LIABILITY',
    systemRole: 'NOTES_PAYABLE',
    liquidityClass: 'CURRENT',
    cashFlowClass: 'FINANCING',
  },
  {
    code: '2600',
    name: 'Accrued Expenses',
    type: 'LIABILITY',
    systemRole: 'ACCRUED_LIABILITY',
    liquidityClass: 'CURRENT',
    cashFlowClass: 'OPERATING',
  },
  // Interest accrued on a loan but not yet paid (AC-089).
  {
    code: '2700',
    name: 'Interest Payable',
    type: 'LIABILITY',
    systemRole: 'INTEREST_PAYABLE',
    liquidityClass: 'CURRENT',
    cashFlowClass: 'OPERATING',
  },

  // 3000 FOUNDER EQUITY — company-level only; per-founder accounts below
  {
    code: '3300',
    name: 'Retained Earnings / Company Reserve',
    type: 'EQUITY',
    systemRole: 'RETAINED_EARNINGS',
    cashFlowClass: 'FINANCING',
  },
  // Where an opening-balance entry's difference lands when a migrating
  // business's balances do not balance (AC-189, FR-06).
  {
    code: '3800',
    name: 'Opening Balance Suspense',
    type: 'EQUITY',
    systemRole: 'OPENING_BALANCE_SUSPENSE',
  },
  // EQUITY, not a temporary account (TRD §4.3). This is the account the
  // close clears THROUGH, so it must sit OUTSIDE `type IN (REVENUE,
  // EXPENSE)` — the set the close sweeps and INV-15 asserts zero. INV-15
  // and the close both check it separately, by role, precisely because a
  // clearing account that quietly retains a balance is one of the few ways
  // a close can look successful and be wrong.
  { code: '3900', name: 'P&L Summary (Clearing)', type: 'EQUITY', systemRole: 'INCOME_SUMMARY' },

  // 4000 REVENUE
  {
    code: '4100',
    name: 'Project Revenue',
    type: 'REVENUE',
    systemRole: 'SALES_REVENUE',
    incomeStatementClass: 'OPERATING',
    cashFlowClass: 'OPERATING',
  },
  {
    code: '4200',
    name: 'Time & Materials Revenue',
    type: 'REVENUE',
    incomeStatementClass: 'OPERATING',
    cashFlowClass: 'OPERATING',
  },
  {
    code: '4300',
    name: 'Retainer / Subscription Revenue',
    type: 'REVENUE',
    incomeStatementClass: 'OPERATING',
    cashFlowClass: 'OPERATING',
  },
  {
    code: '4400',
    name: 'Consulting Revenue',
    type: 'REVENUE',
    incomeStatementClass: 'OPERATING',
    cashFlowClass: 'OPERATING',
  },
  {
    code: '4900',
    name: 'Discounts & Write-offs',
    type: 'REVENUE',
    systemRole: 'SALES_DISCOUNTS',
    incomeStatementClass: 'OPERATING',
    cashFlowClass: 'OPERATING',
  },
  // Contra-revenue. Net Sales = Sales - Returns - Discounts, and gross
  // margin (F-34) is computed on NET sales (AC-172).
  {
    code: '4910',
    name: 'Sales Returns',
    type: 'REVENUE',
    systemRole: 'SALES_RETURNS',
    incomeStatementClass: 'OPERATING',
    cashFlowClass: 'OPERATING',
  },

  // 5000 DIRECT COSTS
  //
  // Cost of Goods Sold (AC-133) — what the business paid for the goods it
  // actually sold. In perpetual mode this is charged sale by sale from the
  // layers each sale consumed (FR-100); in periodic mode it is the
  // balancing figure of the period-end worksheet (FR-101).
  {
    code: '5000',
    name: 'Cost of Goods Sold',
    type: 'EXPENSE',
    systemRole: 'COST_OF_GOODS_SOLD',
    incomeStatementClass: 'OPERATING',
    cashFlowClass: 'OPERATING',
  },
  {
    code: '5100',
    name: 'Salaries & Contractor Payments',
    type: 'EXPENSE',
    incomeStatementClass: 'OPERATING',
    cashFlowClass: 'OPERATING',
  },
  {
    code: '5300',
    name: 'Project-Specific Costs',
    type: 'EXPENSE',
    incomeStatementClass: 'OPERATING',
    cashFlowClass: 'OPERATING',
  },

  // The two PERIODIC-mode temporary accounts (AC-141). Purchases and
  // Freight-In accumulate all period and are cleared to zero by the
  // period-end COGS entry — Document 1 §3.5 is explicit that failing to
  // clear them leaves both sitting on the books alongside COGS,
  // double-counting the same cost. They are EXPENSE-typed so the period
  // close's temporary-account sweep and INV-15 both already know what to
  // do with anything left in them.
  //
  // A perpetual business never touches either: its purchases go straight
  // into 1350 Inventory and its freight is added to the cost of the stock
  // it brought in (AC-097).
  {
    code: '5400',
    name: 'Purchases',
    type: 'EXPENSE',
    systemRole: 'PURCHASES',
    incomeStatementClass: 'OPERATING',
    cashFlowClass: 'OPERATING',
  },
  {
    code: '5500',
    name: 'Freight-In',
    type: 'EXPENSE',
    systemRole: 'FREIGHT_IN',
    incomeStatementClass: 'OPERATING',
    cashFlowClass: 'OPERATING',
  },
  // Stock the books say is there and the shelf says is not (AC-143).
  // Deliberately NOT a contra account: shrinkage is a real cost the
  // business incurred, not a reduction of another figure, and netting it
  // into Cost of Goods Sold would hide the one number a shopkeeper most
  // needs to see on its own. Only a perpetual business can ever record
  // one — the periodic equation absorbs the same loss silently, which is
  // the honest limitation the count report has to state.
  {
    code: '5600',
    name: 'Inventory Shrinkage',
    type: 'EXPENSE',
    systemRole: 'INVENTORY_SHRINKAGE',
    incomeStatementClass: 'OPERATING',
    cashFlowClass: 'OPERATING',
  },

  // Contra-expense (FR-87). The payables mirror of 4900/4910: a purchase
  // return or a vendor discount reduces what a period COST, and it is
  // recorded here rather than against the original expense account —
  // touching that would restate a period that may already be closed.
  //
  // These two carry roles the AccountRole enum has had all along
  // (PURCHASE_RETURNS, PURCHASE_DISCOUNTS) with NO account behind them, so
  // `resolve()` threw for both until FR-87 needed them.
  {
    code: '5900',
    name: 'Purchase Returns',
    type: 'EXPENSE',
    systemRole: 'PURCHASE_RETURNS',
    incomeStatementClass: 'OPERATING',
    cashFlowClass: 'OPERATING',
  },
  {
    code: '5910',
    name: 'Purchase Discounts',
    type: 'EXPENSE',
    systemRole: 'PURCHASE_DISCOUNTS',
    incomeStatementClass: 'OPERATING',
    cashFlowClass: 'OPERATING',
  },

  // 6000 OPERATING EXPENSES
  {
    code: '6100',
    name: 'Facilities',
    type: 'EXPENSE',
    incomeStatementClass: 'OPERATING',
    cashFlowClass: 'OPERATING',
  },
  {
    code: '6200',
    name: 'Tooling & Subscriptions',
    type: 'EXPENSE',
    incomeStatementClass: 'OPERATING',
    cashFlowClass: 'OPERATING',
  },
  // Non-operating: the cost of financing, not of operating (AC-161).
  {
    code: '6250',
    name: 'Interest Expense',
    type: 'EXPENSE',
    systemRole: 'INTEREST_EXPENSE',
    incomeStatementClass: 'NON_OPERATING',
    cashFlowClass: 'OPERATING',
  },
  {
    code: '6300',
    name: 'Marketing',
    type: 'EXPENSE',
    incomeStatementClass: 'OPERATING',
    cashFlowClass: 'OPERATING',
  },
  {
    code: '6400',
    name: 'Professional Fees',
    type: 'EXPENSE',
    incomeStatementClass: 'OPERATING',
    cashFlowClass: 'OPERATING',
  },
  {
    code: '6500',
    name: 'Banking & Gateway Fees',
    type: 'EXPENSE',
    incomeStatementClass: 'OPERATING',
    cashFlowClass: 'OPERATING',
  },
  {
    code: '6600',
    name: 'Travel & Admin',
    type: 'EXPENSE',
    incomeStatementClass: 'OPERATING',
    cashFlowClass: 'OPERATING',
  },
  {
    code: '6700',
    name: 'Depreciation',
    type: 'EXPENSE',
    systemRole: 'DEPRECIATION_EXPENSE',
    incomeStatementClass: 'OPERATING',
  },
  // Amortization is depreciation's intangible twin and gets its own line
  // rather than sharing 6700 (FR-123 wants an intangibles schedule that
  // mirrors FR-116's, and a shared account would make the two
  // indistinguishable on the Income Statement).
  {
    code: '6750',
    name: 'Amortization',
    type: 'EXPENSE',
    systemRole: 'AMORTIZATION_EXPENSE',
    incomeStatementClass: 'OPERATING',
  },
  // Debit-normal (EXPENSE), not OTHER, so BalanceEngine's isDebitNormal
  // reports its balance with the correct sign — a Loss on Disposal
  // behaves exactly like every other expense account (Company Asset
  // Register, Architecture §13.4 AS-05, founder decision 2026-07-27: two
  // separate accounts, never a single netting account).
  {
    code: '6800',
    name: 'Loss on Asset Disposal',
    type: 'EXPENSE',
    systemRole: 'LOSS_ON_DISPOSAL',
    incomeStatementClass: 'NON_OPERATING',
    cashFlowClass: 'INVESTING',
  },
  // Office Expense Register (Client Management & Business Operations,
  // founder decision 2026-08-09) — every Office Expense posts here
  // regardless of its free-text category, the same "one fixed account"
  // precedent Subscriptions already established with 6200.
  {
    code: '6900',
    name: 'Office Expenses',
    type: 'EXPENSE',
    systemRole: 'OFFICE_EXPENSE',
    incomeStatementClass: 'OPERATING',
    cashFlowClass: 'OPERATING',
  },

  // A receivable judged uncollectible (AC-109, FR-77). Operating: bad debt
  // is a normal cost of selling on credit, not an unusual item.
  {
    code: '6950',
    name: 'Bad Debt Expense',
    type: 'EXPENSE',
    systemRole: 'BAD_DEBT_EXPENSE',
    incomeStatementClass: 'OPERATING',
    cashFlowClass: 'OPERATING',
  },

  // 7000 NON-OPERATING INCOME
  //
  // REVENUE, not a sixth `OTHER` type (TRD §4.3). These three are earnings
  // of the period and must be closed into equity like any other earnings —
  // when they were typed OTHER the close never swept them, so a gain on
  // disposal was published as profit on the Income Statement and never
  // reached retained earnings, and both invariant checks agreed with the
  // close rather than with the statement.
  //
  // `incomeStatementClass: NON_OPERATING` is what keeps them out of Sales.
  // The type says "this is earnings, close it"; the class says "report it
  // below operating income" — two separate questions that the single
  // `OTHER` type used to answer at once, badly. Without the class, a
  // one-off gain would land in Revenue and flatter the gross margin (F-34)
  // on trading the business never did.
  {
    code: '7100',
    name: 'Gain on Asset Disposal',
    type: 'REVENUE',
    systemRole: 'GAIN_ON_DISPOSAL',
    incomeStatementClass: 'NON_OPERATING',
    cashFlowClass: 'INVESTING',
  },
  // Money Deposit "Add Money" (founder direction 2026-08-12) — any income
  // that isn't a client payment, interest, or an asset-disposal gain.
  {
    code: '7200',
    name: 'Other Income',
    type: 'REVENUE',
    systemRole: 'OTHER_INCOME',
    incomeStatementClass: 'NON_OPERATING',
    cashFlowClass: 'OPERATING',
  },
  {
    code: '7300',
    name: 'Interest Income',
    type: 'REVENUE',
    systemRole: 'INTEREST_INCOME',
    incomeStatementClass: 'NON_OPERATING',
    cashFlowClass: 'OPERATING',
  },
];

export const FOUNDER_NAMES = ['Abul Bashar Maruf', 'Mohiuddin'] as const;

/** 3100/3200 Capital and 3110/3210 Profit Share, one pair per founder. */
export function founderAccountSeeds(
  founderName: string,
  capitalCode: string,
  profitShareCode: string,
): AccountSeed[] {
  return [
    {
      code: capitalCode,
      name: `Founder Capital — ${founderName}`,
      type: 'EQUITY',
      equitySubtype: 'CAPITAL',
      founderName,
      // Per-owner role: 3100 and 3200 legitimately SHARE this role, kept
      // apart by founderId via the per-owner partial unique index. That is
      // the whole point of TR-COA-03 — a business-wide unique index here
      // would make a second owner's capital account impossible to create.
      systemRole: 'OWNER_CAPITAL',
      cashFlowClass: 'FINANCING',
    },
    {
      code: profitShareCode,
      name: `Founder Profit Share — ${founderName}`,
      type: 'EQUITY',
      equitySubtype: 'PROFIT_SHARE',
      founderName,
      // Bound to OWNER_DRAWINGS by the period-close work: closing step 4
      // (FR-142) is "debit Retained Earnings, credit each owner's Drawings
      // account", and this IS the account an owner's withdrawal debits.
      //
      // Sign convention differs from the textbook and every consumer must
      // read it from the account TYPE, not assume: Profit Share is
      // credit-normal here, while a classical Drawings account is
      // debit-normal contra-equity. A withdrawal debits it either way, so an
      // account holding only withdrawals carries a negative balance and the
      // equity section ADDS it rather than subtracting. Same arithmetic,
      // different presentation.
      systemRole: 'OWNER_DRAWINGS',
      cashFlowClass: 'FINANCING',
    },
  ];
}

/**
 * Every account the seed writes: the shared chart plus one Capital and one
 * Profit Share account per founder.
 *
 * Derived, never counted by hand. `seed.ts`'s own verification and the API
 * integration test both read this, so the seed, the database and the test
 * cannot hold three different opinions about how big the chart is.
 */
export function seededAccountCodes(): string[] {
  const founderAccounts = [
    ...founderAccountSeeds(FOUNDER_NAMES[0], '3100', '3110'),
    ...founderAccountSeeds(FOUNDER_NAMES[1], '3200', '3210'),
  ];
  return [...NON_FOUNDER_ACCOUNTS, ...founderAccounts].map((account) => account.code);
}

export const SEEDED_ACCOUNT_COUNT = seededAccountCodes().length;
