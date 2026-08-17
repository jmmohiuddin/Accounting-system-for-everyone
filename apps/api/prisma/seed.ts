/* eslint-disable no-console -- this is a CLI seed script; console output is its actual UI */
import {
  PrismaClient,
  type AccountType,
  type EquitySubtype,
  type AccountRole,
  type LiquidityClass,
  type IncomeStatementClass,
  type CashFlowClass,
} from '@prisma/client';
import { generateId } from '../src/lib/id.js';
import { fiscalYearBounds, fiscalYearOf } from '../src/services/close-service/fiscal-year.js';

/**
 * Phase 1A seed data: the two founders, the Chart of Accounts (Architecture
 * §2.4, plus the two implementation clarifications documented at the top of
 * schema.prisma — account 3900 P&L Summary and the OPENING_BALANCE entry
 * type), the current fiscal period, and default policies (Development
 * Specification §7 Pre-Phase-1 Configuration Checklist).
 *
 * Idempotent: safe to run more than once (upserts throughout).
 *
 * Every `create` block below supplies `id: generateId()` explicitly
 * (implementation rule 1 — UUID v7, application-generated, no Prisma
 * `@default`) and every monetary Policy value is a decimal-string literal,
 * never a native JSON number (implementation rule 3).
 */

const prisma = new PrismaClient();

interface AccountSeed {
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
}

const NON_FOUNDER_ACCOUNTS: AccountSeed[] = [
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

const FOUNDER_NAMES = ['Abul Bashar Maruf', 'Mohiuddin'] as const;

/** TAG-02's own suggested starter set — editable, not mandatory; founders
 * can rename or archive any of these, and add their own. */
const STARTER_TAGS = [
  'Marketing',
  'Office',
  'Urgent',
  'Tax',
  'Recurring',
  'Subscription',
  'Client',
  'Internal',
] as const;

/** 3100/3200 Capital and 3110/3210 Profit Share, one pair per founder. */
function founderAccountSeeds(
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

async function main() {
  console.log('Seeding founders...');
  const founders = new Map<string, string>(); // name -> id
  for (const name of FOUNDER_NAMES) {
    const founder = await prisma.founder.upsert({
      where: { name },
      update: {},
      create: { id: generateId(), name },
    });
    founders.set(name, founder.id);
    console.log(`  ✓ ${name} (${founder.id})`);
  }

  console.log('Seeding Chart of Accounts...');
  const founderAccounts = [
    ...founderAccountSeeds('Abul Bashar Maruf', '3100', '3110'),
    ...founderAccountSeeds('Mohiuddin', '3200', '3210'),
  ];
  const allAccounts = [...NON_FOUNDER_ACCOUNTS, ...founderAccounts];

  for (const acc of allAccounts) {
    const founderId = acc.founderName ? founders.get(acc.founderName) : undefined;
    await prisma.account.upsert({
      where: { code: acc.code },
      // Roles, TYPE and classifications ARE re-applied on re-seed; `name`
      // stays untouched so a business's own renaming survives. Without
      // this, any database seeded before the semantic-roles change keeps a
      // chart with no roles and an engine that cannot resolve a single
      // account — and `update: {}` would hide it silently.
      //
      // `type` is on this list, and that is a correction. It was excluded
      // alongside `name` as if the two were the same kind of thing, and
      // they are not: a name is a label a business owns, while a type
      // decides the account's normal balance, which statement it appears
      // on, and — the reason it matters here — whether the period close
      // sweeps it into equity. When `OTHER` was retired (TRD §4.3, migration
      // 20260817110000), a re-seed without this line would have left 7100 /
      // 7200 / 7300 on their old type: net income published but never
      // closed into retained earnings, with INV-09 passing throughout. That
      // is exactly the shape of the bug this project already shipped once,
      // where a role was bound only if you happened to migrate rather than
      // seed. A migration fixes an EXISTING database; a seed builds a NEW
      // one; neither substitutes for the other.
      update: {
        type: acc.type,
        systemRole: acc.systemRole,
        liquidityClass: acc.liquidityClass,
        incomeStatementClass: acc.incomeStatementClass,
        cashFlowClass: acc.cashFlowClass,
        isSystem: acc.systemRole !== undefined,
      },
      create: {
        id: generateId(),
        code: acc.code,
        name: acc.name,
        type: acc.type,
        equitySubtype: acc.equitySubtype,
        founderId,
        systemRole: acc.systemRole,
        liquidityClass: acc.liquidityClass,
        incomeStatementClass: acc.incomeStatementClass,
        cashFlowClass: acc.cashFlowClass,
        // An account the engine resolves by role may be renamed and
        // renumbered but never deleted (FR-10, FR-12).
        isSystem: acc.systemRole !== undefined,
      },
    });
  }
  console.log(
    `  ✓ ${allAccounts.length} accounts (${NON_FOUNDER_ACCOUNTS.length} shared + ${founderAccounts.length} per-founder)`,
  );

  console.log('Seeding current fiscal period (Bangladesh statutory year, July–June)...');
  // The July–June convention is NOT restated here. It used to be — this block
  // computed `fyStartYear` by hand — and that made the seed a second, silent
  // authority on which calendar year a fiscal year is labelled by. Both now
  // come from `close-service/fiscal-year.ts`, which is also what
  // `openFiscalYear` generates every later year's grid from, so the seeded
  // year and every year opened after it cannot describe the calendar
  // differently.
  const fyStartYear = fiscalYearOf(new Date());
  const { start: periodStart, end: periodEnd } = fiscalYearBounds(fyStartYear);
  await prisma.fiscalPeriod.upsert({
    where: { periodStart_periodEnd: { periodStart, periodEnd } },
    update: {},
    // A single YEAR-granularity period, which is what this row has always
    // been — the `period_type` and `fiscal_year` columns just let it say so.
    // Later years are opened through `CloseService.openFiscalYear`, at
    // whatever granularity the founder closes at; this one exists only so a
    // freshly seeded database can post at all.
    create: {
      id: generateId(),
      periodStart,
      periodEnd,
      periodType: 'YEAR',
      fiscalYear: fyStartYear,
      status: 'OPEN',
    },
  });
  console.log(
    `  ✓ ${periodStart.toISOString().slice(0, 10)} to ${periodEnd.toISOString().slice(0, 10)}, OPEN`,
  );

  console.log('Seeding default policies (Development Specification §7)...');
  // Monetary values are decimal-string literals, never native JSON numbers
  // (implementation rule 3 — JSON numbers are IEEE754 doubles, exactly the
  // float risk this rule exists to prevent). Non-monetary values (booleans,
  // day counts, relative scoring weights) are plain JSON as usual.
  const policies: Record<string, unknown> = {
    reserve_enabled: false,
    reserve_floor_amount: '0.00',
    expense_receipt_threshold: '5000.00',
    asset_capitalization_threshold: '50000.00',
    reconciliation_date_tolerance_days: 3,
    financial_health_weights: {
      cashRunway: 30,
      profitTrend: 25,
      expenseControl: 20,
      reserveAdequacy: 15,
      reconciliationCurrency: 10,
    },
    founder_loan_interest_enabled: false,
    // Subscriptions & Renewals Register (Architecture §15, founder
    // decision 2026-07-30) — SUB-02's "reminder N days before renewal
    // (configurable)". This Policy's first real Service Layer consumer.
    subscription_reminder_window_days: 14,
  };
  for (const [key, value] of Object.entries(policies)) {
    await prisma.policy.upsert({
      where: { key },
      update: {},
      create: { key, value: value as never },
    });
  }
  console.log(`  ✓ ${Object.keys(policies).length} policies`);

  console.log('Seeding starter tags (Architecture TAG-02)...');
  for (const name of STARTER_TAGS) {
    await prisma.tag.upsert({ where: { name }, update: {}, create: { id: generateId(), name } });
  }
  console.log(`  ✓ ${STARTER_TAGS.length} tags`);

  await verifySeed({
    expectedFounders: FOUNDER_NAMES.length,
    expectedAccounts: allAccounts.length,
    expectedPolicies: Object.keys(policies).length,
    expectedTags: STARTER_TAGS.length,
    fiscalPeriodStart: periodStart,
    fiscalPeriodEnd: periodEnd,
  });

  console.log('Seed complete.');
}

/**
 * Seed Verification Requirement (Development Specification, 2026-07-16):
 * seeding is never "ran it, looks fine" — this queries the database back
 * and reports each expected fact explicitly, failing loudly (non-zero
 * exit, via main()'s catch handler) if any don't hold, rather than
 * silently leaving a bad seed state for a later step to trip over.
 */
async function verifySeed(expected: {
  expectedFounders: number;
  expectedAccounts: number;
  expectedPolicies: number;
  expectedTags: number;
  fiscalPeriodStart: Date;
  fiscalPeriodEnd: Date;
}) {
  console.log('Verifying seed...');
  const failures: string[] = [];

  const founderCount = await prisma.founder.count();
  logCheck('Founders', founderCount, expected.expectedFounders, failures);

  const accountCount = await prisma.account.count();
  logCheck('Chart of Accounts', accountCount, expected.expectedAccounts, failures);

  const policyCount = await prisma.policy.count();
  logCheck('Policies', policyCount, expected.expectedPolicies, failures);

  // >= not ===: founders may have already created their own tags beyond
  // the starter set by the time this seed is re-run (it's idempotent, not
  // exclusive) — only the starter set itself is what this seed guarantees.
  const tagCount = await prisma.tag.count();
  const tagsOk = tagCount >= expected.expectedTags;
  console.log(
    `  ${tagsOk ? '✓' : '✗'} Tags: ${tagCount}${tagsOk ? '' : ` (expected at least ${expected.expectedTags})`}`,
  );
  if (!tagsOk) failures.push('Tags');

  const fiscalPeriod = await prisma.fiscalPeriod.findUnique({
    where: {
      periodStart_periodEnd: {
        periodStart: expected.fiscalPeriodStart,
        periodEnd: expected.fiscalPeriodEnd,
      },
    },
  });
  const fiscalOk = fiscalPeriod?.status === 'OPEN';
  console.log(
    `  ${fiscalOk ? '✓' : '✗'} Fiscal Year: ${fiscalOk ? 'OK (current period exists, OPEN)' : 'MISSING or not OPEN'}`,
  );
  if (!fiscalOk) failures.push('Fiscal Year');

  // Money Accounts are founder-provided (real bank/wallet names), never
  // seeded here (Development Specification §7, item 9) — this check
  // confirms the table itself is reachable, not any particular count.
  const moneyAccountCount = await prisma.moneyAccount.count();
  console.log(`  ✓ Money Accounts: OK (table reachable, ${moneyAccountCount} configured so far)`);

  if (failures.length > 0) {
    throw new Error(`Seed verification failed: ${failures.join(', ')}`);
  }
  console.log('Seed verification passed.');
}

function logCheck(label: string, actual: number, expected: number, failures: string[]) {
  const ok = actual === expected;
  console.log(`  ${ok ? '✓' : '✗'} ${label}: ${actual}${ok ? '' : ` (expected ${expected})`}`);
  if (!ok) failures.push(label);
}

main()
  .catch((err) => {
    console.error(err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
