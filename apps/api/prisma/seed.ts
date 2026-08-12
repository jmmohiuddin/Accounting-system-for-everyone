/* eslint-disable no-console -- this is a CLI seed script; console output is its actual UI */
import { PrismaClient, type AccountType, type EquitySubtype } from '@prisma/client';
import { generateId } from '../src/lib/id.js';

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
}

const NON_FOUNDER_ACCOUNTS: AccountSeed[] = [
  // 1000 ASSETS
  { code: '1100', name: 'Bank Account(s)', type: 'ASSET' },
  { code: '1120', name: 'Mobile Wallet (bKash/Nagad)', type: 'ASSET' },
  { code: '1150', name: 'Cash on Hand', type: 'ASSET' },
  { code: '1200', name: 'Accounts Receivable (Client Due)', type: 'ASSET' },
  { code: '1250', name: 'Due from Founders (Founder Loans)', type: 'ASSET' },
  { code: '1300', name: 'Prepayments', type: 'ASSET' },
  { code: '1500', name: 'Fixed Assets', type: 'ASSET' },

  // 2000 LIABILITIES
  { code: '2100', name: 'Accounts Payable (Vendor Due)', type: 'LIABILITY' },
  { code: '2200', name: 'Deferred Revenue', type: 'LIABILITY' },
  { code: '2300', name: 'VAT Payable', type: 'LIABILITY' },
  { code: '2400', name: 'Corporate Tax Provision', type: 'LIABILITY' },
  // Money Deposit "Add Money" (founder direction 2026-08-12) — a founder
  // lending money TO the business, the opposite direction of 1250 "Due
  // from Founders" (the business lending to a founder).
  { code: '2500', name: 'Loans from Founders', type: 'LIABILITY' },
  { code: '2600', name: 'Accrued Expenses', type: 'LIABILITY' },

  // 3000 FOUNDER EQUITY — company-level only; per-founder accounts below
  { code: '3300', name: 'Retained Earnings / Company Reserve', type: 'EQUITY' },
  { code: '3900', name: 'P&L Summary (Clearing)', type: 'OTHER' },

  // 4000 REVENUE
  { code: '4100', name: 'Project Revenue', type: 'REVENUE' },
  { code: '4200', name: 'Time & Materials Revenue', type: 'REVENUE' },
  { code: '4300', name: 'Retainer / Subscription Revenue', type: 'REVENUE' },
  { code: '4400', name: 'Consulting Revenue', type: 'REVENUE' },
  { code: '4900', name: 'Discounts & Write-offs', type: 'REVENUE' },

  // 5000 DIRECT COSTS
  { code: '5100', name: 'Salaries & Contractor Payments', type: 'EXPENSE' },
  { code: '5300', name: 'Project-Specific Costs', type: 'EXPENSE' },

  // 6000 OPERATING EXPENSES
  { code: '6100', name: 'Facilities', type: 'EXPENSE' },
  { code: '6200', name: 'Tooling & Subscriptions', type: 'EXPENSE' },
  { code: '6300', name: 'Marketing', type: 'EXPENSE' },
  { code: '6400', name: 'Professional Fees', type: 'EXPENSE' },
  { code: '6500', name: 'Banking & Gateway Fees', type: 'EXPENSE' },
  { code: '6600', name: 'Travel & Admin', type: 'EXPENSE' },
  { code: '6700', name: 'Depreciation', type: 'EXPENSE' },
  // Debit-normal (EXPENSE), not OTHER, so BalanceEngine's isDebitNormal
  // reports its balance with the correct sign — a Loss on Disposal
  // behaves exactly like every other expense account (Company Asset
  // Register, Architecture §13.4 AS-05, founder decision 2026-07-27: two
  // separate accounts, never a single netting account).
  { code: '6800', name: 'Loss on Asset Disposal', type: 'EXPENSE' },
  // Office Expense Register (Client Management & Business Operations,
  // founder decision 2026-08-09) — every Office Expense posts here
  // regardless of its free-text category, the same "one fixed account"
  // precedent Subscriptions already established with 6200.
  { code: '6900', name: 'Office Expenses', type: 'EXPENSE' },

  // 7000 OTHER
  // Credit-normal (OTHER), matching Interest Income's own precedent for
  // a non-operating gain (Architecture §13.4 AS-05, founder decision
  // 2026-07-27).
  { code: '7100', name: 'Gain on Asset Disposal', type: 'OTHER' },
  // Money Deposit "Add Money" (founder direction 2026-08-12) — any income
  // that isn't a client payment, interest, or an asset-disposal gain.
  { code: '7200', name: 'Other Income', type: 'OTHER' },
  { code: '7300', name: 'Interest Income', type: 'OTHER' },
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
    },
    {
      code: profitShareCode,
      name: `Founder Profit Share — ${founderName}`,
      type: 'EQUITY',
      equitySubtype: 'PROFIT_SHARE',
      founderName,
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
      update: {},
      create: {
        id: generateId(),
        code: acc.code,
        name: acc.name,
        type: acc.type,
        equitySubtype: acc.equitySubtype,
        founderId,
      },
    });
  }
  console.log(
    `  ✓ ${allAccounts.length} accounts (${NON_FOUNDER_ACCOUNTS.length} shared + ${founderAccounts.length} per-founder)`,
  );

  console.log('Seeding current fiscal period (Bangladesh statutory year, July–June)...');
  const now = new Date();
  // If we're in Jan–Jun, the fiscal year started the previous July.
  const fyStartYear = now.getUTCMonth() >= 6 ? now.getUTCFullYear() : now.getUTCFullYear() - 1;
  const periodStart = new Date(Date.UTC(fyStartYear, 6, 1)); // July 1
  const periodEnd = new Date(Date.UTC(fyStartYear + 1, 5, 30)); // June 30
  await prisma.fiscalPeriod.upsert({
    where: { periodStart_periodEnd: { periodStart, periodEnd } },
    update: {},
    create: { id: generateId(), periodStart, periodEnd, status: 'OPEN' },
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
