/* eslint-disable no-console -- this is a CLI seed script; console output is its actual UI */
import { PrismaClient, type AssetClass } from '@prisma/client';
import { generateId } from '../src/lib/id.js';
import { fiscalYearBounds, fiscalYearOf } from '../src/services/close-service/fiscal-year.js';
// The chart of accounts itself lives in its own module, so something other
// than this CLI can read it — see that file's header for why five hundred
// lines moved. This script still WRITES the chart; it no longer also
// declares it.
import { founderAccountSeeds, FOUNDER_NAMES, NON_FOUNDER_ACCOUNTS } from './chart-of-accounts.js';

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

/**
 * FR-112 ("default useful lives per category, editable") and FR-120 (the
 * five intangible kinds the requirement names by hand).
 *
 * These are DEFAULTS in the strict sense: copied onto an Asset at
 * acquisition and never read again, so editing one tomorrow cannot restate
 * an existing asset's schedule. They must stay in step with the INSERT in
 * prisma/migrations/20260817200000_depreciation_and_intangibles — that
 * migration builds them on a database that ALREADY has assets classified by
 * the old enum, this list builds them on a database being created for the
 * first time. Both are needed and neither substitutes for the other.
 */
const ASSET_CATEGORIES = [
  { name: 'EQUIPMENT', assetClass: 'TANGIBLE', months: 60 },
  { name: 'FURNITURE', assetClass: 'TANGIBLE', months: 120 },
  { name: 'ELECTRONICS', assetClass: 'TANGIBLE', months: 36 },
  { name: 'VEHICLE', assetClass: 'TANGIBLE', months: 60 },
  { name: 'OTHER', assetClass: 'TANGIBLE', months: 60 },
  { name: 'PATENT', assetClass: 'INTANGIBLE', months: 240 },
  { name: 'COPYRIGHT', assetClass: 'INTANGIBLE', months: 240 },
  { name: 'TRADEMARK', assetClass: 'INTANGIBLE', months: 120 },
  { name: 'LICENCE', assetClass: 'INTANGIBLE', months: 60 },
  { name: 'SOFTWARE', assetClass: 'INTANGIBLE', months: 36 },
] as const satisfies readonly {
  name: string;
  assetClass: AssetClass;
  months: number;
}[];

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
        // Re-applied for the same reason `type` is: a contra account that
        // has forgotten it is one is ADDED to its section instead of
        // subtracted from it, which overstates fixed assets by twice the
        // accumulated depreciation and balances perfectly while doing so.
        isContra: acc.isContra ?? false,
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
        isContra: acc.isContra ?? false,
        // An account the engine resolves by role may be renamed and
        // renumbered but never deleted (FR-10, FR-12).
        isSystem: acc.systemRole !== undefined,
      },
    });
  }

  // The contra PAIRINGS, in a second pass: 1550 points at 1500 and 1650 at
  // 1600, and a single pass cannot reference an account it has not created
  // yet regardless of how the list is ordered.
  for (const acc of allAccounts) {
    if (!acc.contraOfCode) continue;
    const parent = await prisma.account.findUnique({ where: { code: acc.contraOfCode } });
    if (!parent) {
      throw new Error(
        `Account ${acc.code} declares itself contra of ${acc.contraOfCode}, which is not seeded`,
      );
    }
    await prisma.account.update({
      where: { code: acc.code },
      data: { contraOfAccountId: parent.id },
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
    // Inventory (FR-91, FR-92). Perpetual and FIFO are the defaults the
    // TRD's own schema block gives, and each is the safer of its pair:
    // perpetual is the only system that can measure stock going missing
    // (AC-143), and FIFO is the one method in the set that is accepted
    // everywhere the others are, with no caution attached.
    inventory_system: 'PERPETUAL',
    default_costing_method: 'FIFO',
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

  console.log('Seeding asset categories (FR-112, FR-120)...');
  for (const category of ASSET_CATEGORIES) {
    await prisma.assetCategory.upsert({
      where: { name: category.name },
      // `update: {}` on purpose, and it is the opposite call from the one
      // the Chart of Accounts makes above. A role binding is the ENGINE's
      // and must be re-asserted; a default useful life is the BUSINESS's,
      // FR-112 says so in the word "editable", and a re-seed that reset an
      // edited life to 60 months would undo a deliberate decision without
      // saying so.
      update: {},
      create: {
        id: generateId(),
        name: category.name,
        assetClass: category.assetClass,
        defaultUsefulLifeMonths: category.months,
        defaultDepreciationMethod: 'STRAIGHT_LINE',
      },
    });
  }
  console.log(`  ✓ ${ASSET_CATEGORIES.length} asset categories`);

  await verifySeed({
    expectedFounders: FOUNDER_NAMES.length,
    expectedAccounts: allAccounts.length,
    expectedPolicies: Object.keys(policies).length,
    expectedTags: STARTER_TAGS.length,
    expectedAssetCategories: ASSET_CATEGORIES.length,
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
  expectedAssetCategories: number;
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

  // >= not ===, same reasoning as Tags: FR-112 lets a business add its own
  // categories, and this seed guarantees the starter set exists, not that
  // it is the whole set.
  const assetCategoryCount = await prisma.assetCategory.count();
  const categoriesOk = assetCategoryCount >= expected.expectedAssetCategories;
  console.log(
    `  ${categoriesOk ? '✓' : '✗'} Asset Categories: ${assetCategoryCount}${
      categoriesOk ? '' : ` (expected at least ${expected.expectedAssetCategories})`
    }`,
  );
  if (!categoriesOk) failures.push('Asset Categories');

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
