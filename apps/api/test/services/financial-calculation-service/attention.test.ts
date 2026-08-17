import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import { NeedsAttentionServiceImpl } from '../../../src/services/financial-calculation-service/attention.js';
import type { AdjustmentService } from '../../../src/services/adjustment-service/types.js';
import type { ClientDueService } from '../../../src/services/client-due-service/types.js';
import type { VendorDueService } from '../../../src/services/vendor-due-service/types.js';
import type { VerificationReportService } from '../../../src/services/verification-report-service/types.js';
import type { FiscalPeriodRepository } from '../../../src/repositories/fiscal-period-repository/types.js';
import type { MoneyAccountRepository } from '../../../src/repositories/money-account-repository/types.js';
import type { StatementImportRepository } from '../../../src/repositories/statement-import-repository/types.js';

/**
 * "Needs attention" (FR-176).
 *
 * Every source below is stubbed, on purpose. What this service does is not
 * compute anything — each figure it reports was already computed by the
 * service that owns it, and those services have their own live-database
 * tests. What this service DECIDES is which signals are worth interrupting
 * a founder for, in what order, and what it says when a source cannot be
 * read at all. Those are the decisions under test here, and a live database
 * would only make them slower to state.
 */

const ZERO = new Prisma.Decimal(0);

function stubVerification(over: Partial<{ failed: number; warnings: number }> = {}) {
  return {
    run: vi.fn().mockResolvedValue({
      generatedAt: '2026-08-17T00:00:00.000Z',
      overallStatus: 'PASS',
      headline: '',
      summary: '',
      passed: 14,
      failed: over.failed ?? 0,
      warnings: over.warnings ?? 0,
      findings: [],
      limitations: [],
    }),
  } as unknown as VerificationReportService;
}

function stubMoneyAccounts(ids: string[] = []) {
  return {
    findMany: vi.fn().mockResolvedValue(ids.map((id) => ({ id }))),
  } as unknown as MoneyAccountRepository;
}

function stubStatements(byAccount: Record<string, { status: string }[]> = {}) {
  return {
    findByMoneyAccount: vi
      .fn()
      .mockImplementation((id: string) => Promise.resolve(byAccount[id] ?? [])),
  } as unknown as StatementImportRepository;
}

function stubAdjustments(proposals: { amount: Prisma.Decimal }[] = []) {
  return {
    proposeAdjustments: vi.fn().mockResolvedValue(proposals),
  } as unknown as AdjustmentService;
}

function stubPeriods(periods: { status: string; periodEnd: Date }[] = []) {
  return { findAll: vi.fn().mockResolvedValue(periods) } as unknown as FiscalPeriodRepository;
}

function stubClientDue(overdueTotal = ZERO, overdueInvoices = 0) {
  return {
    getClientDueReport: vi.fn().mockResolvedValue({
      companyTotalDue: overdueTotal,
      overdueTotal,
      aging: [],
      clients: [
        {
          client: { id: 'c1' },
          totalDue: overdueTotal,
          invoices: Array.from({ length: overdueInvoices }, () => ({ overdue: true })),
        },
      ],
    }),
  } as unknown as ClientDueService;
}

function stubVendorDue(overdueTotal = ZERO, overdueBills = 0) {
  return {
    getVendorDueReport: vi.fn().mockResolvedValue({
      companyTotalDue: overdueTotal,
      overdueTotal,
      aging: [],
      vendors: [
        {
          vendor: { id: 'v1' },
          totalDue: overdueTotal,
          bills: Array.from({ length: overdueBills }, () => ({ overdue: true })),
        },
      ],
    }),
  } as unknown as VendorDueService;
}

interface Overrides {
  verification?: VerificationReportService;
  moneyAccounts?: MoneyAccountRepository;
  statements?: StatementImportRepository;
  adjustments?: AdjustmentService;
  periods?: FiscalPeriodRepository;
  clientDue?: ClientDueService;
  vendorDue?: VendorDueService;
}

/** Everything quiet unless a test says otherwise, so each test states only
 * the one condition it is about. */
function build(over: Overrides = {}): NeedsAttentionServiceImpl {
  return new NeedsAttentionServiceImpl(
    over.verification ?? stubVerification(),
    over.moneyAccounts ?? stubMoneyAccounts(),
    over.statements ?? stubStatements(),
    over.adjustments ?? stubAdjustments(),
    over.periods ?? stubPeriods(),
    over.clientDue ?? stubClientDue(),
    over.vendorDue ?? stubVendorDue(),
  );
}

const NOW = new Date('2026-08-17T00:00:00.000Z');

describe('NeedsAttentionServiceImpl', () => {
  it('says nothing at all when there is nothing to say', async () => {
    // A panel that always has something in it is a panel a founder learns
    // to scroll past, and then the one time it matters they scroll past
    // that too. Silence has to be a reachable state.
    expect(await build().getNeedsAttention(NOW)).toEqual([]);
  });

  it('surfaces a failed integrity check, which previously reached the user through nothing at all', async () => {
    // The Verification Engine has run since Phase 1A and was reachable only
    // by navigating to its own screen and asking. Nobody navigates to a
    // screen to ask whether it has bad news, so a broken ledger could sit
    // unmentioned indefinitely. This is the whole reason FR-176 exists.
    const items = await build({ verification: stubVerification({ failed: 2 }) }).getNeedsAttention(
      NOW,
    );

    expect(items).toHaveLength(1);
    expect(items[0]!.kind).toBe('INTEGRITY_CHECK_FAILED');
    expect(items[0]!.severity).toBe('CRITICAL');
    expect(items[0]!.actionHref).toBe('/verification');
    expect(items[0]!.count).toBe(2);
  });

  it('ranks a broken ledger above everything else waiting', async () => {
    // Severity is an ordering decision, and it is made here rather than in
    // a component: two screens rendering the same list must not disagree
    // about which problem is the worst one (principle A6).
    const items = await build({
      verification: stubVerification({ failed: 1 }),
      clientDue: stubClientDue(new Prisma.Decimal('50000.00'), 3),
      periods: stubPeriods([{ status: 'OPEN', periodEnd: new Date('2026-07-31T00:00:00.000Z') }]),
    }).getNeedsAttention(NOW);

    expect(items.map((item) => item.kind)).toEqual([
      'INTEGRITY_CHECK_FAILED',
      'PERIOD_PAST_ITS_END',
      'OVERDUE_FROM_CLIENTS',
    ]);
  });

  it('gives every item something to do and somewhere to do it', async () => {
    // FR-176's actual requirement. An attention panel that names a problem
    // without a route to fix it is a nag: the founder is told they have a
    // problem and left to find the screen themselves, which is worse than
    // not being told, because now they are worried as well as lost.
    const items = await build({
      verification: stubVerification({ failed: 1 }),
      moneyAccounts: stubMoneyAccounts(['m1']),
      statements: stubStatements({ m1: [{ status: 'IN_PROGRESS' }] }),
      adjustments: stubAdjustments([{ amount: new Prisma.Decimal('1200.00') }]),
      periods: stubPeriods([{ status: 'OPEN', periodEnd: new Date('2026-07-31T00:00:00.000Z') }]),
      clientDue: stubClientDue(new Prisma.Decimal('50000.00'), 3),
      vendorDue: stubVendorDue(new Prisma.Decimal('9000.00'), 1),
    }).getNeedsAttention(NOW);

    expect(items).toHaveLength(6);
    for (const item of items) {
      expect(item.whatToDo.length, item.id).toBeGreaterThan(0);
      expect(item.actionLabel.length, item.id).toBeGreaterThan(0);
      expect(item.actionHref.startsWith('/'), item.id).toBe(true);
      // The instruction must not be the headline again. An item that says
      // "3 bills are overdue" twice has told the founder nothing they did
      // not already have.
      expect(item.whatToDo, item.id).not.toBe(item.title);
    }
  });

  it('counts only the statements still part-way through', async () => {
    const items = await build({
      moneyAccounts: stubMoneyAccounts(['m1', 'm2']),
      statements: stubStatements({
        m1: [{ status: 'IN_PROGRESS' }, { status: 'COMPLETED' }],
        m2: [{ status: 'IN_PROGRESS' }],
      }),
    }).getNeedsAttention(NOW);

    expect(items).toHaveLength(1);
    expect(items[0]!.count).toBe(2);
    expect(items[0]!.actionHref).toBe('/reconciliation');
  });

  it('totals the waiting adjustments rather than making the reader add them up', async () => {
    const items = await build({
      adjustments: stubAdjustments([
        { amount: new Prisma.Decimal('1200.00') },
        { amount: new Prisma.Decimal('800.50') },
      ]),
    }).getNeedsAttention(NOW);

    // A6: the client formats this string, it never derives it. If the sum
    // were left to the browser, the dashboard and the Adjustments screen
    // could disagree about the same total.
    expect(items[0]!.amount).toBe('2000.50');
    expect(items[0]!.count).toBe(2);
  });

  it('names the period that ended, not the one we are living in', async () => {
    // `currentPeriod()` returns the period containing today, which by
    // definition has not ended and therefore can never be the period this
    // item is about. Getting this backwards would produce a panel that
    // nags every single day and never once about a real overdue close.
    const items = await build({
      periods: stubPeriods([
        { status: 'OPEN', periodEnd: new Date('2026-08-31T00:00:00.000Z') },
        { status: 'OPEN', periodEnd: new Date('2026-07-31T00:00:00.000Z') },
        { status: 'LOCKED', periodEnd: new Date('2026-06-30T00:00:00.000Z') },
      ]),
    }).getNeedsAttention(NOW);

    expect(items).toHaveLength(1);
    expect(items[0]!.title).toContain('31 July 2026');
  });

  it('names the oldest overdue period, so a founder three months behind is told where to start', async () => {
    const items = await build({
      periods: stubPeriods([
        { status: 'OPEN', periodEnd: new Date('2026-07-31T00:00:00.000Z') },
        { status: 'OPEN', periodEnd: new Date('2026-05-31T00:00:00.000Z') },
        { status: 'OPEN', periodEnd: new Date('2026-06-30T00:00:00.000Z') },
      ]),
    }).getNeedsAttention(NOW);

    expect(items[0]!.title).toContain('31 May 2026');
    expect(items[0]!.count).toBe(3);
  });

  it('stays silent about overdue money when nothing is overdue', async () => {
    const items = await build({
      clientDue: stubClientDue(ZERO, 0),
      vendorDue: stubVendorDue(ZERO, 0),
    }).getNeedsAttention(NOW);

    expect(items).toEqual([]);
  });

  it('turns a source it cannot read into a visible item, never into silence', async () => {
    // The failure this guards is the one that would make the whole feature
    // worse than useless: the integrity read throws, the error is swallowed,
    // and the founder is shown an empty, reassuring panel at the exact
    // moment their books might be broken. "We could not check" and "nothing
    // is wrong" are different facts and the panel must say which it means.
    const broken = {
      run: vi.fn().mockRejectedValue(new Error('database unreachable')),
    } as unknown as VerificationReportService;

    const items = await build({ verification: broken }).getNeedsAttention(NOW);

    expect(items).toHaveLength(1);
    expect(items[0]!.kind).toBe('COULD_NOT_CHECK');
    expect(items[0]!.severity).toBe('CRITICAL');
    expect(items[0]!.actionHref).toBe('/verification');
  });

  it('still reports the other five sources when one of them throws', async () => {
    // Each probe settles on its own. One broken source deciding whether the
    // founder hears about the rest is how a whole panel disappears over a
    // single slow query.
    const broken = {
      getClientDueReport: vi.fn().mockRejectedValue(new Error('boom')),
    } as unknown as ClientDueService;

    const items = await build({
      clientDue: broken,
      adjustments: stubAdjustments([{ amount: new Prisma.Decimal('10.00') }]),
    }).getNeedsAttention(NOW);

    expect(items.map((item) => item.kind).sort()).toEqual([
      'ADJUSTMENT_WAITING',
      'COULD_NOT_CHECK',
    ]);
  });

  it('asks for every adjustment due by today, not only this period’s', async () => {
    // A row that came due two months ago and was forgotten is the only kind
    // this panel exists to catch. Anchoring the window to the current period
    // would hide exactly that row.
    const adjustments = stubAdjustments();
    await build({ adjustments }).getNeedsAttention(NOW);

    const [from, to] = vi.mocked(adjustments.proposeAdjustments).mock.calls[0]!;
    expect(from.getTime()).toBe(0);
    expect(to).toBe(NOW);
  });
});
