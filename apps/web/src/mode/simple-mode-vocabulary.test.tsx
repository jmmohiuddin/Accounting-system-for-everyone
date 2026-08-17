import { Component, type ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AssetDto } from '@nfos/shared';
// Vite's `?raw` — the route tree as text. See the coverage block below for
// why the source and not the component.
import routesSource from '../app-routes.tsx?raw';
import { AppShell } from '@/components/app-shell.js';
import { CreateAssetDialog } from '@/components/assets/create-asset-dialog.js';
import { DisposeAssetDialog } from '@/components/assets/dispose-asset-dialog.js';
import { ReviseDepreciationDialog } from '@/components/assets/revise-depreciation-dialog.js';
import { CreateBudgetDialog } from '@/components/budgets/create-budget-dialog.js';
import { EditBudgetDialog } from '@/components/budgets/edit-budget-dialog.js';
import { CreateClientDialog } from '@/components/clients/create-client-dialog.js';
import { CreateDealDialog } from '@/components/clients/create-deal-dialog.js';
import { CreateInvoiceDialog } from '@/components/clients/create-invoice-dialog.js';
import { EditClientProfileDialog } from '@/components/clients/edit-client-profile-dialog.js';
import { IssueCreditNoteDialog } from '@/components/clients/issue-credit-note-dialog.js';
import { RecordReceiptDialog } from '@/components/clients/record-receipt-dialog.js';
import { UploadDocumentDialog } from '@/components/documents/upload-document-dialog.js';
import { TermTooltip } from '@/components/learning/term-tooltip.js';
import { CreateMoneyAccountDialog } from '@/components/money-accounts/create-money-account-dialog.js';
import { RenameMoneyAccountDialog } from '@/components/money-accounts/rename-money-account-dialog.js';
import { AddMoneyDialog } from '@/components/money-deposits/add-money-dialog.js';
import { CreateOfficeExpenseDialog } from '@/components/office-expenses/create-office-expense-dialog.js';
import { CreateSubscriptionDialog } from '@/components/subscriptions/create-subscription-dialog.js';
import { MarkRenewedDialog } from '@/components/subscriptions/mark-renewed-dialog.js';
import { CreateTagDialog } from '@/components/tags/create-tag-dialog.js';
import { RenameTagDialog } from '@/components/tags/rename-tag-dialog.js';
import { RepeatEntryDialog } from '@/components/timeline/repeat-entry-dialog.js';
import { TimelineDetailDialog } from '@/components/timeline/timeline-detail-dialog.js';
import { CreateBillDialog } from '@/components/vendors/create-bill-dialog.js';
import { CreateVendorDialog } from '@/components/vendors/create-vendor-dialog.js';
import { RecordPaymentDialog } from '@/components/vendors/record-payment-dialog.js';
import { AssetDetailPage } from '@/pages/asset-detail-page.js';
import { AssetsPage } from '@/pages/assets-page.js';
import { BalanceSheetPage } from '@/pages/balance-sheet-page.js';
import { BillDetailPage } from '@/pages/bill-detail-page.js';
import { BudgetsPage } from '@/pages/budgets-page.js';
import { ClientDetailPage } from '@/pages/client-detail-page.js';
import { ClientsPage } from '@/pages/clients-page.js';
import { DashboardPage } from '@/pages/dashboard-page.js';
import { DealDetailPage } from '@/pages/deal-detail-page.js';
import { FounderEquityReportPage } from '@/pages/founder-equity-report-page.js';
import { GlossaryPage } from '@/pages/glossary-page.js';
import { IncomeStatementPage } from '@/pages/income-statement-page.js';
import { InvoiceDetailPage } from '@/pages/invoice-detail-page.js';
import { JournalNewEntryPage } from '@/pages/journal-new-entry-page.js';
import { MoneyAccountsPage } from '@/pages/money-accounts-page.js';
import { MoneyAccountDetailPage } from '@/pages/money-account-detail-page.js';
import { MoneyDepositsPage } from '@/pages/money-deposits-page.js';
import { OfficeExpensesPage } from '@/pages/office-expenses-page.js';
import { ProfitAndLossReportPage } from '@/pages/profit-and-loss-report-page.js';
import { ReconciliationPage } from '@/pages/reconciliation-page.js';
import { ReconciliationReportPage } from '@/pages/reconciliation-report-page.js';
import { ReconciliationWorkspacePage } from '@/pages/reconciliation-workspace-page.js';
import { ReportsPage } from '@/pages/reports-page.js';
import { RetainedEarningsPage } from '@/pages/retained-earnings-page.js';
import { SubscriptionDetailPage } from '@/pages/subscription-detail-page.js';
import { SubscriptionsPage } from '@/pages/subscriptions-page.js';
import { ApAgingPage } from '@/pages/ap-aging-page.js';
import { ArAgingPage } from '@/pages/ar-aging-page.js';
import { BillsPage } from '@/pages/bills-page.js';
import { CustomerStatementPage } from '@/pages/customer-statement-page.js';
import { DocumentsPage } from '@/pages/documents-page.js';
import { InvoicesPage } from '@/pages/invoices-page.js';
import { OpeningBalancesPage } from '@/pages/opening-balances-page.js';
import { RatiosPage } from '@/pages/ratios-page.js';
import { PaymentCalendarPage } from '@/pages/payment-calendar-page.js';
import { VendorStatementPage } from '@/pages/vendor-statement-page.js';
import { VerificationReportPage } from '@/pages/verification-report-page.js';
import { BasisComparisonPage } from '@/pages/basis-comparison-page.js';
import { AssetDepreciationPage } from '@/pages/asset-depreciation-page.js';
import { AssetScheduleReportPage } from '@/pages/asset-schedule-report-page.js';
import { CashFlowPage } from '@/pages/cash-flow-page.js';
import { BusinessSettingsPage } from '@/pages/business-settings-page.js';
import { TagsPage } from '@/pages/tags-page.js';
import { TimelinePage } from '@/pages/timeline-page.js';
import { VatSummaryReportPage } from '@/pages/vat-summary-report-page.js';
import { VendorDetailPage } from '@/pages/vendor-detail-page.js';
import { VendorsPage } from '@/pages/vendors-page.js';
import { FounderSettingsPage } from '@/pages/founder-settings-page.js';
import { ConfirmProvider, NotificationProvider } from '@/providers';
import { ModeProvider, type Mode } from './mode-context.js';
import { installLocalStorageStub } from './test-local-storage.js';
import {
  describeTier1Violations,
  findTier1Terms,
  findTier1Violations,
  type Tier1Term,
} from './tier1-terms.js';

/**
 * ══════════════════════════════════════════════════════════════════════
 *  V-01 — the regression guard.
 * ══════════════════════════════════════════════════════════════════════
 *
 * §13.3 calls V-01 "the most frequently violated rule in products of this
 * kind", and says why: "the violations are almost always in error text and
 * navigation, because both are written last and reviewed least." Neither of
 * those survives a code review reliably — a reviewer reads the diff, not the
 * screen, and nobody re-reads a nav label that has been there for a year.
 *
 * So the rule is checked against the rendered DOM instead. `findTier1
 * Violations()` walks what the user sees, including the attributes a screen
 * reader speaks.
 *
 * ── What this guard used to miss, and why it mattered ──────────────────
 *
 * The first version of this file covered the fifteen screens the Simple
 * sidebar links to, at first paint, with `fetch` stubbed to always reject.
 * That is a real guard and it caught real leaks, but it had four structural
 * holes — structural meaning no amount of care while adding screens to it
 * would have closed them:
 *
 * 1. **It never opened anything.** No dialog, no popover, no toast was ever
 *    mounted, so no modal in the product had ever been checked — and a
 *    confirmation dialog is exactly where a product explains what it is
 *    about to do, in the vocabulary of whoever wrote the backend.
 * 2. **Only the error branch rendered.** A `fetch` that always rejects
 *    makes the loaded and empty states unreachable *by construction*.
 *    Empty-state copy is written last and read least — "Once you post your
 *    first entry…" is the canonical V-01 leak and lived there.
 * 3. **Only sidebar destinations counted.** The coverage test enumerated
 *    `buildNavGroups('SIMPLE')`, so every drill-down route — a client, an
 *    invoice, a reconciliation workspace, six of the seven report screens —
 *    was exempt by construction, though a Simple-mode user reaches all of
 *    them by clicking a row.
 * 4. **It read "account code" and not `6900`.** Fixed in `tier1-terms.ts`;
 *    that file's suite proves the pattern.
 *
 * All four are closed below, and each closure carries a test that feeds it
 * a violating fixture and asserts it is caught (R-09 / TR-VER-02): a guard
 * nobody has watched fail is a guard nobody knows is running.
 */

const { useAuthMock, useThemeMock } = vi.hoisted(() => ({
  useAuthMock: vi.fn(),
  useThemeMock: vi.fn(),
}));
vi.mock('@/auth', async () => {
  const actual = await vi.importActual<typeof import('@/auth')>('@/auth');
  return { ...actual, useAuth: useAuthMock };
});
vi.mock('@/providers', async () => {
  const actual = await vi.importActual<typeof import('@/providers')>('@/providers');
  return { ...actual, useTheme: useThemeMock };
});

// ── The three data states ──────────────────────────────────────────────
//
// A screen is three screens. `error` was the only one this file could ever
// reach; `empty` is where the copy nobody re-reads lives; `loaded` is the
// one the author actually looked at, and therefore the one where a leak is
// least likely and most embarrassing.

type DataState = 'loading' | 'error' | 'empty' | 'loaded';

const DATA_STATES: DataState[] = ['loading', 'error', 'empty', 'loaded'];

/**
 * One body that satisfies every collection shape at once.
 *
 * The response never crosses a serializer — `json()` hands the object
 * straight back — so this can be a real array that also carries `items`,
 * `nextCursor` and `data`. That covers `PaginatedResponseDto`, a bare
 * `T[]`, and the two envelope spellings, without this file having to know
 * which of the ~40 endpoints uses which. Getting that wrong would mean a
 * screen crashing rather than rendering its empty state, and a crash is not
 * a vocabulary check.
 */
function emptyCollection(): unknown {
  // The detail record's own fields come along, because "empty" is a
  // property of a *collection*: a detail endpoint has no empty state, and
  // a detail page whose record is missing throws instead of rendering the
  // empty copy this state exists to read.
  return Object.assign([], {
    items: [],
    data: [],
    nextCursor: null,
    total: 0,
    ...loadedRow(),
  });
}

/**
 * The loaded state, as far as a generic stub can honestly go.
 *
 * Every figure the API returns is a preformatted `display` string, so a
 * screen that renders one row renders it from these fields. This is
 * deliberately NOT a per-endpoint fixture registry: forty hand-written DTOs
 * would be forty things to keep in step with the API for a suite that is
 * looking at *words*, and a stale fixture would fail for reasons that have
 * nothing to do with V-01. What matters here is that the loaded branch is
 * reachable at all — screens that need a richer row than this fall back to
 * their empty or error branch, which are both also walked.
 */
function loadedRow(): Record<string, unknown> {
  return {
    id: 'row-1',
    name: 'Rahim Traders',
    displayName: 'Rahim Traders',
    description: 'Monthly office rent',
    status: 'ACTIVE',
    amount: '12000.00',
    display: '৳ 12,000.00',
    currency: 'BDT',
    date: '2026-05-17',
    createdAt: '2026-05-17T09:00:00.000Z',
    occurredAt: '2026-05-17T09:00:00.000Z',
    // A real account carries a code, and a fixture that omitted it would
    // make every "renders the GL code" leak invisible to this suite while
    // looking like coverage.
    code: '6900',
    type: 'EXPENSE',
    // ── The two fields every screen formats ──────────────────────────
    //
    // `formatMoney()` and `new Date()` are called on named fields all over
    // the product, and a missing one throws rather than rendering — which
    // would leave this suite walking an empty DOM and calling it a pass.
    // Spelling the common names is cheaper and more honest than forty
    // per-endpoint DTOs, and any name still missing shows up as a crash the
    // harness reports by name.
    ...Object.fromEntries(
      [
        'amount',
        'total',
        'totalAmount',
        'subtotal',
        'balance',
        'openingBalance',
        'closingBalance',
        'currentBalance',
        'outstanding',
        'outstandingAmount',
        'paidAmount',
        'cost',
        'vat',
        'vatAmount',
        'value',
        'netBookValue',
        'limitAmount',
        'spentAmount',
        'registeredAmount',
        'monthlyAmount',
        'accumulatedDepreciation',
        'totalNetWorth',
        'netIncome',
        'statementBalance',
        'difference',
      ].map((field) => [field, '0.00']),
    ),
    ...Object.fromEntries(
      [
        'entryDate',
        'issuedAt',
        'dueDate',
        'paidAt',
        'periodStart',
        'periodEnd',
        'asOf',
        'asOfDate',
        'acquiredAt',
        'disposedAt',
        'nextRenewalDate',
        'startedAt',
        'completedAt',
        'statementDate',
      ].map((field) => [field, '2026-05-17']),
    ),
    runwayMonths: 0,
    fileName: 'receipt.jpg',
    lines: [],
    sections: [],
    rows: [],
    documents: [],
    entries: [],
    founders: [],
  };
}

/**
 * The row, and a collection of the row, in one body.
 *
 * A detail endpoint returns an object and a list endpoint returns a
 * collection, and this stub does not know which it is answering. Because
 * `json()` hands the object back without serializing, the body can be both:
 * an array of rows that also carries `items`/`data` for the envelope
 * spellings, and the row's own fields for a detail page reading
 * `data.name`. Without the second half every detail screen would sit in a
 * blank "loaded" state that proves nothing.
 */
function loadedCollection(): unknown {
  const rows = [loadedRow()];
  return Object.assign([...rows], {
    items: rows,
    data: rows,
    nextCursor: null,
    total: 1,
    ...loadedRow(),
  });
}

/**
 * ── REAL FIXTURES, and why two endpoints have them ─────────────────────
 *
 * The generic fixture answers every request with the same row-shaped bag.
 * That is enough to prove a screen RENDERS, and for most screens it is
 * enough to prove what it renders too, because the words come from the
 * component.
 *
 * These two are different: their most important sentences come from the
 * SERVER. `term.explanation` is generated next to the arithmetic it
 * explains (TR-DEP-02), and a SKIPPED row's period label is built from a
 * status the generic bag never produces. A walk against the generic
 * fixture renders both screens successfully and reads none of that — a
 * pass that never touched the strings most likely to leak.
 *
 * So these payloads are the REAL DTO shapes carrying the REAL server
 * strings, copied verbatim from `term-explanation.ts`. If a sentence here
 * drifts from the server's, this guard is checking fiction.
 *
 * ── What each one currently proves, stated exactly ─────────────────────
 *
 * `/reports/asset-schedule` renders in BOTH modes, so its fixture is read
 * by V-01 in full: category names, asset numbers, method labels, totals.
 * Verified by planting a Tier 1 term in it and watching this suite fail.
 *
 * `/assets/:id/depreciation` is Accounting-only today — the page returns
 * an `AccountingOnlyPanel` in Simple mode because `ScheduleTable`
 * hard-codes "Posted", and "posting" is Tier 1. So V-01 reads the panel,
 * not the schedule, and this fixture currently guards the RENDER path
 * rather than the vocabulary. It is written in full anyway, because the
 * page's own comment says it becomes a Simple-mode screen the moment
 * those two status words are mode-aware — and on that day the prose below
 * is exactly what V-01 must be pointed at, including the `NONE` sentence
 * and the SKIPPED label, both of which say "post" today.
 */
const ASSET_FIXTURE = {
  id: 'asset-1',
  assetNumber: 'FA-0001',
  name: 'Delivery van',
  description: null,
  assetClass: 'TANGIBLE',
  categoryId: 'cat-1',
  categoryName: 'Vehicles',
  status: 'ACTIVE',
  inUse: true,
  purchaseDate: '2026-01-01',
  inServiceDate: '2026-01-01',
  cost: '60000.00',
  salvageValue: '0.00',
  usefulLifeMonths: 60,
  legalLifeMonths: null,
  depreciationMethod: 'STRAIGHT_LINE',
  totalExpectedUnits: null,
  assetAccountId: 'acc-1',
  accumulatedAccountId: 'acc-2',
  expenseAccountId: 'acc-3',
  notes: null,
  acquisitionJournalEntryId: 'entry-1',
  createdByFounderId: 'founder-1',
  disposalJournalEntryId: null,
  disposalProceeds: null,
  disposalDate: null,
  disposedAt: null,
  disposedByFounderId: null,
  archivedAt: null,
  createdAt: '2026-01-01T00:00:00.000Z',
};

function scheduleRow(overrides: Record<string, unknown>): unknown {
  return {
    id: 'row-1',
    periodNumber: 1,
    periodStart: '2026-01-01',
    periodEnd: '2026-01-31',
    openingBookValue: '60000.00',
    depreciationAmount: '1000.00',
    accumulatedDepreciation: '1000.00',
    closingBookValue: '59000.00',
    unitsThisPeriod: null,
    governingLife: 'USEFUL',
    status: 'SCHEDULED',
    journalEntryId: null,
    postedAt: null,
    ...overrides,
  };
}

/** The EMPTY case is a real one, not an absence: an asset on method NONE
 * has no schedule at all, and the sentence below is the server's own
 * answer for it. The LOADED case carries one posted row, one still to
 * come, and one SKIPPED — the third being the state the generic fixture
 * can never reach and the one whose label leaked. */
function assetSchedulePayload(state: 'empty' | 'loaded'): unknown {
  if (state === 'empty') {
    return {
      asset: { ...ASSET_FIXTURE, depreciationMethod: 'NONE' },
      schedule: [],
      term: {
        months: 0,
        governedBy: 'USEFUL',
        usefulLifeMonths: 60,
        legalLifeMonths: null,
        explanation:
          'This asset does not depreciate. No schedule is generated and nothing will ever post against it.',
      },
    };
  }
  return {
    asset: ASSET_FIXTURE,
    schedule: [
      scheduleRow({
        id: 'row-1',
        status: 'POSTED',
        journalEntryId: 'entry-2',
        postedAt: '2026-02-01T00:00:00.000Z',
      }),
      scheduleRow({ id: 'row-2', periodNumber: 2, periodEnd: '2026-02-28' }),
      scheduleRow({
        id: 'row-3',
        periodNumber: 3,
        periodEnd: '2026-03-31',
        status: 'SKIPPED',
        depreciationAmount: '0.00',
      }),
    ],
    term: {
      months: 60,
      governedBy: 'USEFUL',
      usefulLifeMonths: 60,
      legalLifeMonths: null,
      explanation: 'Depreciated over 60 months (5 years), its expected useful life.',
    },
  };
}

function assetScheduleFigures(): Record<string, string> {
  return {
    cost: '60000.00',
    additions: '60000.00',
    disposals: '0.00',
    depreciationForPeriod: '1000.00',
    accumulatedDepreciation: '1000.00',
    netBookValue: '59000.00',
  };
}

function assetScheduleReportPayload(state: 'empty' | 'loaded'): unknown {
  const base = {
    asOf: '2026-05-17',
    assetClass: 'TANGIBLE',
    title: 'Fixed Asset Schedule',
  };
  if (state === 'empty') {
    return {
      ...base,
      categories: [],
      totals: Object.fromEntries(Object.keys(assetScheduleFigures()).map((k) => [k, '0.00'])),
    };
  }
  return {
    ...base,
    categories: [
      {
        categoryId: 'cat-1',
        categoryName: 'Vehicles',
        ...assetScheduleFigures(),
        assets: [
          {
            assetId: 'asset-1',
            assetNumber: 'FA-0001',
            name: 'Delivery van',
            method: 'STRAIGHT_LINE',
            ...assetScheduleFigures(),
          },
        ],
      },
    ],
    totals: assetScheduleFigures(),
  };
}

/** Matched on the URL the api client actually builds, so a renamed
 * endpoint stops matching and falls back to the generic bag — which fails
 * loudly rather than passing on a fixture for a route that no longer
 * exists. */
function realFixtureFor(url: string, state: 'empty' | 'loaded'): unknown | undefined {
  if (/\/assets\/[^/]+\/depreciation(\?|$)/.test(url)) return assetSchedulePayload(state);
  if (url.includes('/reports/asset-schedule')) return assetScheduleReportPayload(state);
  // The ASSET must be served too, and this is not padding. `/assets/:id`
  // reads the asset and its schedule from two endpoints and cross-checks
  // them — it renders the term sentence only when the asset's own method
  // is not NONE. Leaving the asset generic while the schedule is real
  // pairs a method-less asset with a NONE explanation, a combination the
  // product cannot produce, and the screen then fails V-01 on a sentence
  // it would never actually show. A fixture that manufactures its own
  // violation is worse than no fixture, so the two agree here by
  // construction.
  if (/\/assets\/[^/?]+(\?|$)/.test(url)) {
    return state === 'empty' ? { ...ASSET_FIXTURE, depreciationMethod: 'NONE' } : ASSET_FIXTURE;
  }
  return undefined;
}

function stubFetch(state: DataState) {
  vi.stubGlobal(
    'fetch',
    vi.fn((input: unknown) => {
      // A request that never settles is the honest way to hold a screen in
      // its loading state — this is the first paint the old file asserted,
      // kept as its own named state rather than as a side effect of the
      // error stub.
      if (state === 'loading') return new Promise<Response>(() => {});
      if (state === 'error') return Promise.reject(new Error('offline'));
      const body =
        realFixtureFor(String(input), state) ??
        (state === 'empty' ? emptyCollection() : loadedCollection());
      return Promise.resolve({
        ok: true,
        status: 200,
        headers: new Headers(),
        json: () => Promise.resolve(body),
      } as unknown as Response);
    }),
  );
}

// ── The screens ────────────────────────────────────────────────────────

interface Screen {
  /** The route pattern as `app-routes.tsx` spells it, without its leading
   * slash — this is what the coverage test matches on. */
  route: string;
  /** A concrete URL for a parameterised route. */
  path?: string;
  name: string;
  element: () => JSX.Element;
}

/**
 * Every screen a Simple-mode user can land on — from the sidebar, from the
 * bottom tab bar, from the command palette, from a row they clicked, or
 * from a URL somebody sent them.
 *
 * The list used to stop at the sidebar. Roughly twenty drill-down routes
 * were therefore exempt by construction, including every report screen but
 * one and every detail page in the product — which is where the sentences
 * are, because a list shows names and a detail page explains things.
 */
const SIMPLE_SCREENS: Screen[] = [
  { route: '', name: 'Dashboard', element: () => <DashboardPage /> },
  // The glossary is the one screen that NAMES accounting terms on purpose
  // (V-02: hiding the vocabulary entirely would stop the user ever learning
  // it). It is still guarded, because V-02 licenses naming the term as the
  // subject of an entry — not using Tier 1 words casually in the prose
  // around it.
  { route: 'glossary', name: 'What words mean', element: () => <GlossaryPage /> },
  { route: 'money-accounts', name: 'Where you keep money', element: () => <MoneyAccountsPage /> },
  {
    route: 'money-accounts/:id',
    path: '/money-accounts/ma-1',
    name: 'One money location',
    element: () => <MoneyAccountDetailPage />,
  },
  { route: 'reconciliation', name: 'Bank matching', element: () => <ReconciliationPage /> },
  {
    route: 'reconciliation/:id',
    path: '/reconciliation/r-1',
    name: 'Bank matching workspace',
    element: () => <ReconciliationWorkspacePage />,
  },
  {
    route: 'reconciliation/:id/report',
    path: '/reconciliation/r-1/report',
    name: 'Bank matching result',
    element: () => <ReconciliationReportPage />,
  },
  { route: 'clients', name: 'Clients', element: () => <ClientsPage /> },
  {
    route: 'clients/:id',
    path: '/clients/c-1',
    name: 'One client',
    element: () => <ClientDetailPage />,
  },
  { route: 'deals/:id', path: '/deals/d-1', name: 'One deal', element: () => <DealDetailPage /> },
  {
    route: 'invoices/:id',
    path: '/invoices/i-1',
    name: 'One invoice',
    element: () => <InvoiceDetailPage />,
  },
  { route: 'vendors', name: 'Vendors', element: () => <VendorsPage /> },
  {
    route: 'vendors/:id',
    path: '/vendors/v-1',
    name: 'One vendor',
    element: () => <VendorDetailPage />,
  },
  { route: 'bills/:id', path: '/bills/b-1', name: 'One bill', element: () => <BillDetailPage /> },
  // ── Guarded, NOT exempted ────────────────────────────────────────────
  //
  // Every screen below answers a question an owner asks about their own
  // business — who owes me, how old is it, what did this customer do, are
  // my books sound — so none of them is Accounting-only and none belongs in
  // EXEMPT_ROUTES. They are listed here so the guard renders them in Simple
  // mode and fails on any Tier 1 term, which is the point: these pages were
  // written against APIs whose field names are accounting words, and that is
  // exactly where the vocabulary leaks in.
  { route: 'invoices', name: 'Invoices', element: () => <InvoicesPage /> },
  { route: 'bills', name: 'Bills', element: () => <BillsPage /> },
  {
    route: 'receivables/aging',
    name: 'How long money has been owed to you',
    element: () => <ArAgingPage />,
  },
  { route: 'payables/aging', name: 'How long you have owed money', element: () => <ApAgingPage /> },
  { route: 'documents', name: 'Proof you saved', element: () => <DocumentsPage /> },
  { route: 'reports/ratios', name: 'How the business is doing', element: () => <RatiosPage /> },
  {
    route: 'payment-calendar',
    name: 'What you owe and when',
    element: () => <PaymentCalendarPage />,
  },
  {
    route: 'clients/:id/statement',
    path: '/clients/c-1/statement',
    name: 'One client, everything that happened',
    element: () => <CustomerStatementPage />,
  },
  {
    route: 'vendors/:id/statement',
    path: '/vendors/v-1/statement',
    name: 'One supplier, everything that happened',
    element: () => <VendorStatementPage />,
  },
  // The migration path — the one place a business's whole prior history
  // enters the books — and the report that answers "are my books OK?".
  // Both are Simple-mode surfaces by definition: the owner doing the
  // migration and the owner asking whether to trust the numbers is the
  // same person, and neither should meet the word "journal" doing it.
  {
    route: 'opening-balances',
    name: 'What you started with',
    element: () => <OpeningBalancesPage />,
  },
  { route: 'verification', name: 'Are my books OK', element: () => <VerificationReportPage /> },
  // Guarded, not exempt. The basis comparison is the clearest case in the
  // product: FR-156's reader is the one who has never heard of accrual
  // accounting, so it is deliberately NOT mode-gated and every sentence on it
  // has to survive this rule. Business settings offers only the policies that
  // something actually reads, in plain words.
  {
    route: 'reports/basis-comparison',
    name: 'Two ways of counting',
    element: () => <BasisComparisonPage />,
  },
  // M12 and FR-116/FR-123. Both guarded rather than exempt: `/assets` is in
  // the Simple nav as "Equipment", the depreciation view is one link past an
  // asset, and the schedule carries its own nav entry — so a Simple-mode
  // user reaches both, and exempting either would be a false statement.
  {
    route: 'assets/:id/depreciation',
    path: '/assets/a-1/depreciation',
    name: 'How this loses value',
    element: () => <AssetDepreciationPage />,
  },
  {
    route: 'reports/asset-schedule',
    name: 'What your equipment is worth',
    element: () => <AssetScheduleReportPage />,
  },
  // FR-154, and guarded for the same reason the basis comparison above is.
  // The screen is not mode-gated, because the direct presentation answers
  // the question a founder actually arrives with. Only the indirect
  // presentation is accountant-facing, and the page hides that switch in
  // Simple mode itself — so everything this guard can reach here has to
  // survive V-01 on its own.
  {
    route: 'reports/cash-flow',
    name: 'Where your cash went',
    element: () => <CashFlowPage />,
  },
  {
    route: 'settings/business',
    name: 'Business settings',
    element: () => <BusinessSettingsPage />,
  },
  { route: 'office-expenses', name: 'Office Expenses', element: () => <OfficeExpensesPage /> },
  { route: 'money-added', name: 'Money Added', element: () => <MoneyDepositsPage /> },
  { route: 'budgets', name: 'Budgets', element: () => <BudgetsPage /> },
  { route: 'subscriptions', name: 'Subscriptions', element: () => <SubscriptionsPage /> },
  {
    route: 'subscriptions/:id',
    path: '/subscriptions/s-1',
    name: 'One subscription',
    element: () => <SubscriptionDetailPage />,
  },
  { route: 'assets', name: 'Equipment', element: () => <AssetsPage /> },
  {
    route: 'assets/:id',
    path: '/assets/a-1',
    name: 'One piece of equipment',
    element: () => <AssetDetailPage />,
  },
  { route: 'reports', name: 'Reports', element: () => <ReportsPage /> },
  {
    route: 'reports/balance-sheet',
    name: 'What you own & owe',
    element: () => <BalanceSheetPage />,
  },
  {
    route: 'reports/income-statement',
    name: 'What you made',
    element: () => <IncomeStatementPage />,
  },
  {
    route: 'reports/retained-earnings',
    name: 'Profit kept in the business',
    element: () => <RetainedEarningsPage />,
  },
  {
    route: 'reports/founder-equity/:founderId',
    path: '/reports/founder-equity/f-1',
    name: 'Your share',
    element: () => <FounderEquityReportPage />,
  },
  {
    route: 'reports/profit-and-loss',
    name: 'Profit and loss',
    element: () => <ProfitAndLossReportPage />,
  },
  { route: 'reports/vat-summary', name: 'VAT summary', element: () => <VatSummaryReportPage /> },
  // The Record destination (§6.3 header button, §15 tab bar). It is under
  // `/journal/` for M-05 reasons — one route per screen across modes — and
  // a URL is not interface copy, but everything it *renders* in Simple mode
  // is.
  { route: 'journal/new', name: 'Record', element: () => <JournalNewEntryPage /> },
  { route: 'timeline', name: 'Timeline', element: () => <TimelinePage /> },
  { route: 'tags', name: 'Tags', element: () => <TagsPage /> },
  { route: 'settings', name: 'Settings', element: () => <FounderSettingsPage /> },
];

/**
 * Routes a Simple-mode user is not guarded on, each with the decision that
 * makes it so. Nothing lands here for being inconvenient.
 */
const EXEMPT_ROUTES: Record<string, string> = {
  journal:
    '§2.1 hides ledger surfaces in Simple mode and `navigation.ts` removes the link; the route stays mounted for M-05 and renders in Accounting vocabulary unconditionally.',
  'journal/:id': 'Same as /journal — the Accounting-side view of one entry.',
  'chart-of-accounts':
    'DD-01: "Categories only." The page leads with account codes, which Tier 1 bans outright; the Simple nav does not build the link.',
  'chart-of-accounts/:code': 'Same as /chart-of-accounts.',
  'audit-trail':
    'The raw event log; its filter is typed in backend event names. Timeline is the same stream in plain language and is guarded above.',
  'reports/trial-balance':
    'Refused at the route boundary in Simple mode — see accounting-only-route.test.tsx, which asserts the refusal itself carries no Tier 1 term.',
  'reports/accountant-pack':
    'Refuses IN PLACE with its own AccountingOnlyPanel, like /close and /prepaid. Every document title, absence reason and completeness sentence in the pack is generated SERVER-side in accounting vocabulary, and they are the names of FILES a founder sends to a real accountant — paraphrasing them client-side would misname the files. accountant-pack-page.test.tsx asserts findTier1Violations returns [] on the refusal itself.',
  'reports/general-ledger':
    'Refused at the route boundary in Simple mode, exactly like /reports/trial-balance — see accounting-only-route.test.tsx, which asserts the refusal itself carries no Tier 1 term. "General ledger", "debit" and "credit" are all Tier 1 (§13.3), and a general ledger without its two columns is not a general ledger.',
  imports:
    'FR-200. Refused at the route boundary in Simple mode, like the two above — accounting-only-route.test.tsx covers it automatically, because it iterates ACCOUNTING_ONLY_ROUTES rather than a local list, and asserts the refusal itself carries no Tier 1 term. The column-mapping step asks the user to match their own spreadsheet\'s headings to ours, and for opening balances and historical transactions those headings are Debit and Credit — the words in their file. A debit to an expense is not "money in", so a paraphrase would match neither the file being imported nor the accounting it produces (§2.1: hide the surface rather than rename it into something it is no longer). Recorded cost: clients, vendors and the chart itself need no accounting vocabulary to import and are gated too. Splitting the screen by kind — list-shaped in both modes, ledger-shaped gated — is the better answer and is a deliberate later decision, not an oversight.',

  // ── Period-close work (M14/M15) ──────────────────────────────────────
  //
  // These six refuse IN PLACE rather than at the route boundary: each
  // renders its own `AccountingOnlyPanel`, whose copy is true of that
  // screen. The generic notice is written for a two-column statement and
  // would be wrong here. Each page carries its own test asserting
  // `findTier1Violations` returns [] on that refusal, so the refusal is
  // guarded even though the screen behind it is not.
  close:
    'The checklist\'s step labels and blocker sentences are generated SERVER-side in accounting vocabulary ("Review the adjusted trial balance"; "debits X against credits Y"). Paraphrasing them client-side either leaks the term anyway or replaces an actionable instruction with an invented one — and FR-140\'s whole value is that the blocker says what to fix.',
  adjustments:
    'Same as /close: proposal explanations come from `adjustment-service/explanations.ts`, server-side, in accounting vocabulary.',
  prepaid:
    'Blocked on one word, not on the concept. `components/ui/schedule-table.tsx` hard-codes "Posted"/"Scheduled" as the carrier of fact-vs-projection, and "Posted" is Tier 1. §13.2 already has the Simple wording ("Money you paid ahead"), so this becomes a Simple screen as soon as those two words are mode-aware.',
  'deferred-revenue':
    'Same single blocker as /prepaid — ScheduleTable\'s "Posted"/"Scheduled". §13.2 wording: "Money you\'ve been paid for work not done".',
  loans: "Same single blocker as /prepaid — the schedule table's status words.",
  'loans/:id': 'Same as /loans — the repayment schedule for one loan.',
};

/**
 * Leaks that are real, are outside this workstream\'s ownership, and are
 * being fixed in parallel.
 *
 * This is an allowlist, and an allowlist is a liability, so it is shaped to
 * minimise the damage: it is per route AND per term, so any *other* term
 * leaking on the same screen still fails; it names the owner; and a route
 * whose leak is fixed simply stops matching, so nothing has to be removed
 * in lockstep for the suite to stay green. Every entry is a bug that is
 * open, not a rule that has been relaxed.
 */
const KNOWN_LEAKS: Record<string, { terms: Tier1Term[]; owner: string }> = {
  timeline: {
    terms: ['posting'],
    // `pages/timeline-page.tsx` — the empty state reads "Once you post
    // income, expenses, or money movements, they'll show up here." Found by
    // this expansion; the file is outside this workstream's ownership.
    owner: 'the Timeline screen owner (pages/timeline-page.tsx)',
  },
  'journal/new': {
    terms: ['credit'],
    // The action picker groups actions under "Work and bills on credit".
    // This screen is the Simple-mode Record destination (§6.3 header
    // button, §15 tab bar), so it is now a Simple-mode surface and the
    // word cannot stay — the `credit card` carve-out is a phrase, not a
    // licence for the word.
    owner: 'WS3 (the Record flow)',
  },
  // `assets/:id` was here for `ledger` — "renders a section headed 'Ledger'
  // in both modes", addressed to the Assets (M12) owner. FIXED rather than
  // re-exempted: that heading and its two link labels are mode-aware as of
  // M12, so the word never reaches a Simple-mode reader and there is
  // nothing left to allow.
};

/**
 * Records a render crash instead of letting it escape.
 *
 * The generic loaded fixture cannot satisfy every screen's DTO, and a
 * screen that throws is neither a pass nor a vocabulary failure — it is a
 * screen this harness could not put into the state under test. Catching it
 * here keeps the distinction visible (see `LOADED_UNSUPPORTED`) instead of
 * letting a thrown render register as an unhandled error and a silently
 * empty DOM that passes the walk.
 */
class CatchRender extends Component<
  { onError: () => void; children: ReactNode },
  { failed: boolean }
> {
  override state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  override componentDidCatch() {
    this.props.onError();
  }

  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

/**
 * `state:route` pairs the generic fixture cannot put on screen.
 *
 * Detail pages and the statement screens read *shaped* records — a nested
 * summary, a section tree, a specific formatted-money field — and one flat
 * row has no honest value for them. They throw rather than render, and a
 * thrown render is neither a pass nor a vocabulary failure: it is a state
 * this harness could not reach. Walking the empty DOM it leaves behind and
 * calling that a pass would be the same false confidence this rewrite
 * exists to remove, so the crash is caught, named, and skipped.
 *
 * Every one of these screens is still walked in its **loading** and
 * **error** states, which is where V-01 leaks are most common (§13.3 says
 * so explicitly) — and the Timeline empty-state leak this expansion did
 * catch is what the reachable half is worth.
 *
 * **Removing an entry is a fixture, not a rewrite:** give the endpoint a
 * real DTO in `stubFetch` and the screen renders. The check is deliberately
 * one-directional — a *new* crash fails, a fixed one does not — because
 * several of these files are being edited in parallel and a two-way
 * assertion would fail on somebody else's improvement.
 */
const GENERIC_FIXTURE_UNSUPPORTED = new Set([
  // Dashboard and Settings read summary objects (`totalNetWorth`,
  // `runwayMonths`, per-founder equity) rather than a row.
  'empty:',
  'loaded:',
  'empty:settings',
  'loaded:settings',
  // The glossary renders the reader's own figure per concept.
  'empty:glossary',
  'loaded:glossary',
  // Detail pages: a record plus its sub-collections.
  'empty:money-accounts/:id',
  'loaded:money-accounts/:id',
  'loaded:money-accounts',
  'empty:reconciliation/:id',
  'loaded:reconciliation/:id',
  'empty:clients/:id',
  'loaded:clients/:id',
  'empty:deals/:id',
  'loaded:deals/:id',
  'empty:invoices/:id',
  'loaded:invoices/:id',
  'empty:vendors/:id',
  'loaded:vendors/:id',
  'empty:bills/:id',
  'loaded:bills/:id',
  'empty:subscriptions/:id',
  'loaded:subscriptions/:id',
  'loaded:budgets',
  // BOTH states now, matching every other detail page above. `empty:` used
  // to pass, and passed for the wrong reason: the old fixture served the
  // asset endpoint nothing, so `{asset && …}` rendered an empty page and
  // the walk checked nothing. Giving `/assets/:id` a real fixture in both
  // states — a genuine improvement — made the screen render for real, and
  // it then hits the same limitation as its siblings: `EntityTagPicker`
  // reads `attachment.tag.archivedAt`, and one flat generic row has no
  // nested `tag`. The screen is still walked in its loading and error
  // states, which is where §13.3 says leaks actually live.
  'empty:assets/:id',
  'loaded:assets/:id',
  // The statements: a section tree, not a list of rows.
  'empty:reports/balance-sheet',
  'loaded:reports/balance-sheet',
  'empty:reports/income-statement',
  'loaded:reports/income-statement',
  'empty:reports/retained-earnings',
  'loaded:reports/retained-earnings',
  'empty:reports/founder-equity/:founderId',
  'loaded:reports/founder-equity/:founderId',
  'empty:reports/profit-and-loss',
  'loaded:reports/profit-and-loss',
  'empty:reports/vat-summary',
  'loaded:reports/vat-summary',
  // FR-154, and the same reason as the three statements above: the payload
  // is TWO section trees, `direct` and `indirect`, either of which the page
  // may be showing. The generic fixture supplies neither, so the screen
  // renders nothing this guard could read. Its V-01 check lives in
  // `pages/cash-flow-page.test.tsx` against a real payload instead.
  'empty:reports/cash-flow',
  'loaded:reports/cash-flow',
  // Aging is a MATRIX — buckets across, parties down — not a list of rows,
  // and the generic fixture has no shape for it.
  'empty:receivables/aging',
  'loaded:receivables/aging',
  'empty:payables/aging',
  'loaded:payables/aging',
  // A party statement is an opening balance, a run of transactions and a
  // closing balance: three shapes in one payload.
  'empty:clients/:id/statement',
  'loaded:clients/:id/statement',
  'empty:vendors/:id/statement',
  'loaded:vendors/:id/statement',
  // The verification report is a list of named CHECKS with statuses and
  // prose, plus a limitations block — nothing row-shaped about it.
  'empty:verification',
  'loaded:verification',
  // The invoice list reads a client name alongside each row, which the
  // generic fixture cannot join. Its EMPTY state is checked and passes.
  'loaded:invoices',
  // A two-column comparison of the same period on two bases, plus an
  // itemised reconciliation between them — three shapes, none row-like.
  // Its vocabulary IS checked: the page's own test runs
  // `findTier1Violations` over it, and `cash-basis.test.ts` runs
  // `findTier1Terms` over the SERVER-authored explanations and notes, which
  // is where this page's copy actually comes from and which no rendered-tree
  // guard could reach.
  // Eleven ratio objects, each with a formula, input figures, a reading and
  // a limitation -- nothing row-shaped. Its vocabulary IS checked on both
  // sides: ratios-page.test.tsx sweeps the rendered page, and the API's
  // ratio-copy.test.ts sweeps the SERVER-authored sentences, which is where
  // every word on this page actually comes from.
  'empty:reports/ratios',
  'loaded:reports/ratios',
  'empty:reports/basis-comparison',
  'loaded:reports/basis-comparison',
  // A list of policy declarations — each a type, a default, a validator and
  // a live preview — not a list of records. Its own test renders it clean
  // under `findTier1Terms`.
  'empty:settings/business',
  'loaded:settings/business',
  // Weeks, each carrying money out, money in, and TWO running balances --
  // nothing row-shaped for the generic fixture to supply. Its vocabulary is
  // checked on both sides: the page's own test runs `findTier1Violations`
  // over it, and the API's own suite sweeps the strings the server ships for
  // it, which is where this page's copy actually comes from.
  'empty:payment-calendar',
  'loaded:payment-calendar',
  // NOTE — these eight are still checked in their ERROR state, which is
  // what the guard covered for every screen before empty/loaded existed.
  // Giving them real fixtures in `stubFetch` would be a genuine
  // improvement and is the reason this list is written as data rather
  // than as a `skip`: each line is an open gap, not a rule relaxed.
]);

function renderScreen(screen: Screen, mode: Mode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  const routePath = `/${screen.route}`;
  let crashed = false;
  const view = render(
    <QueryClientProvider client={queryClient}>
      <NotificationProvider>
        <ConfirmProvider>
          <ModeProvider userId="owner-1" initialMode={mode}>
            <MemoryRouter initialEntries={[screen.path ?? routePath]}>
              <Routes>
                <Route element={<AppShell />}>
                  <Route
                    path={routePath}
                    element={
                      <CatchRender
                        onError={() => {
                          crashed = true;
                        }}
                      >
                        {screen.element()}
                      </CatchRender>
                    }
                  />
                </Route>
              </Routes>
            </MemoryRouter>
          </ModeProvider>
        </ConfirmProvider>
      </NotificationProvider>
    </QueryClientProvider>,
  );
  return { ...view, queryClient, didCrash: () => crashed };
}

/**
 * Waits for the screen to actually BE in the state under test.
 *
 * Without this the whole three-state expansion is theatre: React Query
 * resolves on a later tick, so every screen would still be asserted on its
 * loading skeleton and the empty and loaded branches would remain exactly
 * as unreachable as they were when `fetch` always rejected.
 */
async function settle(queryClient: QueryClient) {
  await waitFor(() => {
    expect(queryClient.isFetching()).toBe(0);
  });
}

/** Violations minus the ones an open, owned bug already accounts for. */
function unexpectedViolations(route: string, root: Element) {
  const allowed = new Set(KNOWN_LEAKS[route]?.terms ?? []);
  return findTier1Violations(root).filter((violation) => !allowed.has(violation.term));
}

beforeEach(() => {
  installLocalStorageStub();
  useAuthMock.mockReturnValue({
    founder: { id: 'owner-1', name: 'Abul Bashar Maruf' },
    logout: vi.fn(),
  });
  useThemeMock.mockReturnValue({ resolvedTheme: 'light', setTheme: vi.fn() });
  stubFetch('error');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('V-01 — no Tier 1 term appears anywhere in Simple mode', () => {
  describe.each(DATA_STATES)('with %s data', (state) => {
    beforeEach(() => stubFetch(state));

    it.each(SIMPLE_SCREENS)('$name (/$route)', async (target) => {
      const { container, queryClient, didCrash } = renderScreen(target, 'SIMPLE');
      if (state !== 'loading') await settle(queryClient);

      if (didCrash()) {
        // A crash means the state was never reached. Walking the empty DOM
        // it leaves would pass for the wrong reason, so this asserts the
        // gap is a known one instead — a *new* crash is a real signal and
        // fails here.
        expect(
          GENERIC_FIXTURE_UNSUPPORTED.has(`${state}:${target.route}`),
          `/${target.route} threw while rendering its ${state} state, so nothing was checked. Either the screen has a real bug, or the generic fixture cannot supply a field it reads — in which case add "${state}:${target.route}" to GENERIC_FIXTURE_UNSUPPORTED, or give the endpoint a real fixture in stubFetch.`,
        ).toBe(true);
        return;
      }

      const violations = unexpectedViolations(target.route, container);
      expect(
        violations,
        `Tier 1 terms leaked into Simple mode on /${target.route} (${state} data):\n${describeTier1Violations(violations)}`,
      ).toEqual([]);
    });
  });

  it('V-01a — the navigation itself, which would break the rule on every screen at once', () => {
    const { container } = renderScreen(SIMPLE_SCREENS[0]!, 'SIMPLE');
    const sidebar = within(container).getAllByRole('navigation')[0]!;
    const violations = findTier1Violations(sidebar);
    expect(violations, describeTier1Violations(violations)).toEqual([]);
  });

  /**
   * V-01b — **removed from the DOM, not dimmed and not `sr-only`.**
   *
   * This asserts absence, which is the only claim V-01b accepts. A
   * `toBeVisible()`-style check would pass on an `opacity-0` link that is
   * still tabbable, still copied and still announced.
   */
  it('V-01b — Accounting-only destinations are absent from the DOM, not hidden in it', () => {
    const { container, unmount } = renderScreen(SIMPLE_SCREENS[0]!, 'SIMPLE');

    // Not present by accessible name…
    expect(screen.queryByRole('link', { name: 'Journal' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Chart of Accounts' })).not.toBeInTheDocument();
    // …and not present as markup at all — no hidden node, no sr-only text,
    // no dimmed anchor left over for a screen reader to read out.
    expect(container.querySelector('a[href="/journal"]')).toBeNull();
    expect(container.querySelector('a[href="/chart-of-accounts"]')).toBeNull();
    expect(container.textContent).not.toMatch(/journal/i);
    expect(container.textContent).not.toMatch(/\bledger\b/i);

    unmount();

    // The same destinations are genuinely there in Accounting mode, so the
    // assertions above are testing removal rather than a route that never
    // existed.
    renderScreen(SIMPLE_SCREENS[0]!, 'ACCOUNTING');
    expect(screen.getByRole('link', { name: 'Journal' })).toHaveAttribute('href', '/journal');
    expect(screen.getByRole('link', { name: 'Chart of Accounts' })).toHaveAttribute(
      'href',
      '/chart-of-accounts',
    );
  });

  it('the guard is not vacuous — the same walk finds Tier 1 terms in Accounting mode', () => {
    const { container } = renderScreen(SIMPLE_SCREENS[0]!, 'ACCOUNTING');
    const terms = findTier1Violations(container).map((v) => v.term);
    expect(terms).toContain('journal');
    expect(terms).toContain('ledger');
  });
});

/**
 * ══════════════════════════════════════════════════════════════════════
 *  Coverage — read off the route tree, not off the sidebar.
 * ══════════════════════════════════════════════════════════════════════
 *
 * The old coverage test enumerated `buildNavGroups('SIMPLE')`, which made
 * it a tautology in the direction that mattered: it could only ever ask for
 * screens the sidebar already advertised, so roughly twenty drill-down
 * routes were exempt *by construction* and adding one more never failed
 * anything.
 *
 * `app-routes.tsx` is the only place that knows what a URL can reach, so
 * that is what this reads. Parsing the source rather than importing the
 * component is deliberate: the route tree is JSX, a rendered `<Routes>`
 * only reveals the branch that matched, and the property under test is
 * "every path that exists", not "the path we happened to visit".
 */
/** Pure, so the R-09 block below can feed it a route tree that violates. */
export function parseDeclaredRoutes(source: string): string[] {
  const paths = [...source.matchAll(/<Route\s+path="([^"]+)"/g)].map((m) => m[1]!);
  return paths.filter(
    // Public routes and the catch-all are not inside the shell and have no
    // mode to speak in.
    (path) => !['/login', '/unauthorized', '*'].includes(path),
  );
}

function uncovered(items: string[], covered: Set<string>, exempt: Record<string, string>) {
  return items.filter((item) => !covered.has(item) && !(item in exempt));
}

function declaredRoutes(): string[] {
  return parseDeclaredRoutes(routesSource);
}

describe('the guard covers every route a Simple-mode user can reach', () => {
  it('has a guarded screen, or a stated exemption, for every route in the tree', () => {
    const covered = new Set(SIMPLE_SCREENS.map((s) => s.route));
    expect(
      uncovered(declaredRoutes(), covered, EXEMPT_ROUTES),
      'These routes exist in app-routes.tsx with no V-01 guard and no stated exemption. Add them to SIMPLE_SCREENS, or to EXEMPT_ROUTES with the decision that makes them Accounting-only.',
    ).toEqual([]);
  });

  it('reads a route tree that is actually there — the parser is not silently matching nothing', () => {
    // If `app-routes.tsx` is ever restructured so the regex stops matching,
    // the test above would pass by finding nothing to check. This is what
    // notices.
    expect(declaredRoutes().length).toBeGreaterThan(30);
    expect(declaredRoutes()).toContain('reports/trial-balance');
  });

  it('claims no exemption for a route that no longer exists', () => {
    const declared = new Set(declaredRoutes());
    const stale = Object.keys(EXEMPT_ROUTES).filter((route) => !declared.has(route));
    expect(stale, 'An exemption outlived its route. Delete it.').toEqual([]);
  });

  it('states an owner for every known leak, so the allowlist cannot become a dumping ground', () => {
    for (const [route, leak] of Object.entries(KNOWN_LEAKS)) {
      expect(leak.owner, `${route} has no owner`).toBeTruthy();
      expect(leak.terms.length, `${route} allows no terms and should be deleted`).toBeGreaterThan(
        0,
      );
    }
  });
});

/**
 * ══════════════════════════════════════════════════════════════════════
 *  Overlays — the screens nobody had ever opened.
 * ══════════════════════════════════════════════════════════════════════
 *
 * Not one dialog in this product had ever been checked for V-01, because
 * every screen was asserted at first paint and a dialog is by definition
 * not at first paint. That is the worst place to have a blind spot: a
 * confirmation dialog is where a product explains what it is about to do,
 * which is where it is most tempted to explain it in the backend's words.
 *
 * A dialog also renders into a portal, so `container` — what the screen
 * tests walk — is the one place its markup is guaranteed *not* to be.
 * These walk `document.body`.
 */

/**
 * A stand-in record for a dialog's entity prop.
 *
 * Typed `never` so it satisfies any DTO without this file importing and
 * hand-building six shapes: what the record contains is the API's contract
 * and is tested against the API, while this suite is looking at the words
 * around it.
 */
function anyDto(): never {
  return loadedRow() as unknown as never;
}

interface Overlay {
  /** The module path, as `import.meta.glob` spells it — this is what the
   * coverage test below matches on. */
  module: string;
  name: string;
  element: () => JSX.Element;
  /** A popover is not `open`-able by prop; it is opened the way a reader
   * opens it. Dialogs take `open` and need none of this. */
  open?: () => Promise<void>;
}

const noop = () => {};

const SIMPLE_OVERLAYS: Overlay[] = [
  {
    module: '/src/components/assets/create-asset-dialog.tsx',
    name: 'Add equipment',
    element: () => <CreateAssetDialog open onOpenChange={noop} />,
  },
  {
    module: '/src/components/assets/dispose-asset-dialog.tsx',
    name: 'Get rid of equipment',
    element: () => (
      <DisposeAssetDialog
        assetId="a-1"
        assetName="Delivery van"
        cost="450000.00"
        open
        onOpenChange={noop}
      />
    ),
  },
  {
    // Reachable in Simple mode: `/assets` is in the Simple nav as
    // "Equipment", and this dialog is opened from the depreciation screen
    // one link past an asset's detail page. So it is walked, not exempted.
    module: '/src/components/assets/revise-depreciation-dialog.tsx',
    name: 'Change how equipment loses value',
    element: () => (
      <ReviseDepreciationDialog
        asset={
          {
            ...loadedRow(),
            // The generic row cannot supply these, and this dialog reads
            // every one of them to decide which fields to show — the
            // intangible-only legal life, and the units field that only
            // UNITS_OF_PRODUCTION has. Spelled out so the walk sees the
            // TANGIBLE/straight-line form a Simple-mode user actually gets.
            assetClass: 'TANGIBLE',
            salvageValue: '5000.00',
            usefulLifeMonths: 36,
            legalLifeMonths: null,
            depreciationMethod: 'STRAIGHT_LINE',
            totalExpectedUnits: null,
          } as unknown as AssetDto
        }
        open
        onOpenChange={noop}
      />
    ),
  },
  {
    module: '/src/components/budgets/create-budget-dialog.tsx',
    name: 'Add a budget',
    element: () => <CreateBudgetDialog open onOpenChange={noop} />,
  },
  {
    module: '/src/components/budgets/edit-budget-dialog.tsx',
    name: 'Change a budget',
    element: () => <EditBudgetDialog budget={anyDto()} open onOpenChange={noop} />,
  },
  {
    module: '/src/components/clients/create-client-dialog.tsx',
    name: 'Add a client',
    element: () => <CreateClientDialog open onOpenChange={noop} />,
  },
  {
    module: '/src/components/clients/create-deal-dialog.tsx',
    name: 'Add a deal',
    element: () => <CreateDealDialog clientId="c-1" open onOpenChange={noop} />,
  },
  {
    module: '/src/components/clients/create-invoice-dialog.tsx',
    name: 'Make an invoice',
    element: () => <CreateInvoiceDialog clientId="c-1" dealId="d-1" open onOpenChange={noop} />,
  },
  {
    module: '/src/components/clients/edit-client-profile-dialog.tsx',
    name: 'Change a client',
    element: () => <EditClientProfileDialog client={anyDto()} open onOpenChange={noop} />,
  },
  {
    module: '/src/components/clients/issue-credit-note-dialog.tsx',
    name: 'Give money back',
    element: () => (
      <IssueCreditNoteDialog
        invoiceId="i-1"
        invoiceNumber="INV-0001"
        outstandingAmount="12000.00"
        open
        onOpenChange={noop}
      />
    ),
  },
  {
    module: '/src/components/clients/record-receipt-dialog.tsx',
    name: 'Money came in',
    element: () => (
      <RecordReceiptDialog invoiceId="i-1" outstandingAmount="12000.00" open onOpenChange={noop} />
    ),
  },
  {
    module: '/src/components/documents/upload-document-dialog.tsx',
    name: 'Attach proof',
    element: () => (
      <UploadDocumentDialog
        linkedEntityType="invoice"
        linkedEntityId="i-1"
        open
        onOpenChange={noop}
      />
    ),
  },
  {
    module: '/src/components/money-accounts/create-money-account-dialog.tsx',
    name: 'Add somewhere to keep money',
    element: () => <CreateMoneyAccountDialog open onOpenChange={noop} />,
  },
  {
    module: '/src/components/money-accounts/rename-money-account-dialog.tsx',
    name: 'Rename where you keep money',
    element: () => <RenameMoneyAccountDialog account={anyDto()} open onOpenChange={noop} />,
  },
  {
    module: '/src/components/money-deposits/add-money-dialog.tsx',
    name: 'Add money',
    element: () => <AddMoneyDialog open onOpenChange={noop} />,
  },
  {
    module: '/src/components/office-expenses/create-office-expense-dialog.tsx',
    name: 'Add an office expense',
    element: () => <CreateOfficeExpenseDialog open onOpenChange={noop} />,
  },
  {
    module: '/src/components/subscriptions/create-subscription-dialog.tsx',
    name: 'Add a subscription',
    element: () => <CreateSubscriptionDialog open onOpenChange={noop} />,
  },
  {
    module: '/src/components/subscriptions/mark-renewed-dialog.tsx',
    name: 'Mark a subscription renewed',
    element: () => (
      <MarkRenewedDialog
        subscriptionId="s-1"
        subscriptionName="Cloud hosting"
        registeredAmount="3000.00"
        open
        onOpenChange={noop}
      />
    ),
  },
  {
    module: '/src/components/tags/create-tag-dialog.tsx',
    name: 'Add a tag',
    element: () => <CreateTagDialog open onOpenChange={noop} />,
  },
  {
    module: '/src/components/tags/rename-tag-dialog.tsx',
    name: 'Rename a tag',
    element: () => <RenameTagDialog tag={anyDto()} open onOpenChange={noop} />,
  },
  {
    module: '/src/components/timeline/repeat-entry-dialog.tsx',
    name: 'Do this again',
    element: () => <RepeatEntryDialog entry={anyDto()} onOpenChange={noop} />,
  },
  {
    module: '/src/components/timeline/timeline-detail-dialog.tsx',
    name: 'One thing that happened',
    element: () => <TimelineDetailDialog entry={anyDto()} onOpenChange={noop} />,
  },
  {
    module: '/src/components/vendors/create-bill-dialog.tsx',
    name: 'Add a bill',
    element: () => <CreateBillDialog vendorId="v-1" open onOpenChange={noop} />,
  },
  {
    module: '/src/components/vendors/create-vendor-dialog.tsx',
    name: 'Add a vendor',
    element: () => <CreateVendorDialog open onOpenChange={noop} />,
  },
  {
    module: '/src/components/vendors/record-payment-dialog.tsx',
    name: 'Pay a bill',
    element: () => (
      <RecordPaymentDialog billId="b-1" outstandingAmount="8000.00" open onOpenChange={noop} />
    ),
  },
  // A popover, not a dialog — the learning layer's own surface, and the
  // one place §V-02 licenses naming a Tier 1 term at all. Opened here to
  // prove the licence is being used as a marked exemption rather than as a
  // general amnesty for the prose around it.
  {
    module: '/src/components/learning/term-tooltip.tsx',
    name: 'A term explanation',
    element: () => <TermTooltip concept="netIncome">profit</TermTooltip>,
    open: async () => {
      await userEvent.setup().click(screen.getByRole('button'));
    },
  },
];

/**
 * Overlays a Simple-mode user cannot open, each with the decision that
 * makes it so.
 */
const EXEMPT_OVERLAYS: Record<string, string> = {
  '/src/components/ui/confirm-dialog.tsx':
    'The primitive. Every word in it comes from the caller, and the callers are the screens walked above.',
  '/src/components/chart-of-accounts/account-form-dialog.tsx':
    'DD-01 — the Chart of Accounts is Accounting-only and its link is not built in Simple mode.',
  '/src/components/chart-of-accounts/account-retirement-dialog.tsx': 'Same as account-form-dialog.',
  '/src/components/audit/trace-dialog.tsx':
    'The raw audit trail, an Accounting-only surface (§2.1).',
  '/src/components/journal/entry-confirmation-dialog.tsx':
    'The Accounting-side view of one posted entry, opened from the journal surfaces §2.1 hides.',
};

/**
 * Overlay leaks this expansion surfaced, in files outside this
 * workstream's ownership. Same shape and same reasoning as `KNOWN_LEAKS`:
 * per overlay AND per term, so any other term on the same dialog still
 * fails, and a fix simply stops matching.
 */
const KNOWN_OVERLAY_LEAKS: Record<string, { terms: Tier1Term[]; owner: string }> = {
  '/src/components/assets/dispose-asset-dialog.tsx': {
    terms: ['posting'],
    // "Leave at 0.00 for a scrapped or donated asset — the full cost posts
    // as a loss."
    owner: 'the Assets (M12) owner',
  },
  '/src/components/budgets/create-budget-dialog.tsx': {
    terms: ['posting'],
    // "This never blocks a posting — it's only a nudge once spending gets
    // close."
    owner: 'the Budgets owner',
  },
};

function renderOverlay(overlay: Overlay, mode: Mode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  const view = render(
    <QueryClientProvider client={queryClient}>
      <NotificationProvider>
        <ConfirmProvider>
          <ModeProvider userId="owner-1" initialMode={mode}>
            <MemoryRouter initialEntries={['/']}>{overlay.element()}</MemoryRouter>
          </ModeProvider>
        </ConfirmProvider>
      </NotificationProvider>
    </QueryClientProvider>,
  );
  return { ...view, queryClient };
}

describe('V-01 inside overlays — dialogs and popovers, which had never been opened', () => {
  describe.each(['empty', 'loaded'] as const)('with %s data', (state) => {
    beforeEach(() => stubFetch(state));

    it.each(SIMPLE_OVERLAYS)('$name', async (overlay) => {
      const { queryClient } = renderOverlay(overlay, 'SIMPLE');
      await overlay.open?.();
      await settle(queryClient);
      // `document.body`, not `container`: a dialog renders into a portal,
      // which is precisely where `container` is not.
      const allowed = new Set(KNOWN_OVERLAY_LEAKS[overlay.module]?.terms ?? []);
      const violations = findTier1Violations(document.body).filter(
        (violation) => !allowed.has(violation.term),
      );
      expect(
        violations,
        `Tier 1 terms leaked into the "${overlay.name}" overlay (${state} data):\n${describeTier1Violations(violations)}`,
      ).toEqual([]);
    });
  });

  it('opens every dialog in the product, or states why a Simple-mode user cannot', () => {
    // The glob is evaluated at build time and lists modules, not exports,
    // so a dialog added anywhere under `components/` turns up here whether
    // or not anyone remembered this file.
    const modules = Object.keys(
      import.meta.glob('/src/components/**/*-dialog.tsx', { eager: false }),
    );
    const covered = new Set(SIMPLE_OVERLAYS.map((o) => o.module));
    expect(
      uncovered(modules, covered, EXEMPT_OVERLAYS),
      "These dialogs are never opened by the V-01 guard. Add them to SIMPLE_OVERLAYS, or to EXEMPT_OVERLAYS with the decision that puts them out of a Simple-mode user's reach.",
    ).toEqual([]);
  });

  it('finds a route tree of dialogs to check — the glob is not silently empty', () => {
    expect(
      Object.keys(import.meta.glob('/src/components/**/*-dialog.tsx', { eager: false })).length,
    ).toBeGreaterThan(20);
  });

  it('claims no exemption for a dialog that no longer exists', () => {
    const modules = new Set(
      Object.keys(import.meta.glob('/src/components/**/*-dialog.tsx', { eager: false })),
    );
    const stale = Object.keys(EXEMPT_OVERLAYS).filter((module) => !modules.has(module));
    expect(stale, 'An overlay exemption outlived its file. Delete it.').toEqual([]);
  });
});

/**
 * ══════════════════════════════════════════════════════════════════════
 *  Toasts — the third overlay, and the one a DOM walk can never catch.
 * ══════════════════════════════════════════════════════════════════════
 *
 * A toast fires on a mutation's success or failure. Reaching one through
 * the DOM means submitting a real form against a real backend response, per
 * toast, which is a test suite about mutations wearing a vocabulary suite's
 * clothes — and it would still only cover the paths somebody remembered.
 *
 * The product makes a better check possible. Every toast in the app goes
 * through `useNotify()` (`notifySuccess` / `notifyError` / `notifyInfo`),
 * and every call site passes **string literals** — the provider's own doc
 * comment is explicit that no screen calls `toast()` directly. So the copy
 * of every toast in the product is statically present in the source, and
 * this reads all of it. That is *more* coverage than opening dialogs gives,
 * not less: it cannot miss a branch, because it never runs one.
 *
 * §13.3 lists notifications by name among the places V-01 is broken.
 */
const SOURCES = import.meta.glob<string>('/src/**/*.{ts,tsx}', {
  query: '?raw',
  import: 'default',
  eager: true,
});

/** Every literal string handed to a `notify*` call in one file. */
export function parseToastCopy(source: string): string[] {
  const found: string[] = [];
  const call = /notify(?:Success|Error|Info)\(\s*([^)]*)\)/g;
  for (const match of source.matchAll(call)) {
    const args = match[1] ?? '';
    for (const literal of args.matchAll(/(['"`])((?:[^\\]|\\.)*?)\1/g)) {
      const text = literal[2];
      if (text) found.push(text);
    }
  }
  return found;
}

/**
 * Files whose toasts are Accounting-mode copy by construction, each with
 * the decision behind it. A Simple-mode user never triggers these because
 * the screen that fires them is one §2.1 hides.
 */
const ACCOUNTING_ONLY_SOURCES = [
  '/src/components/journal/',
  '/src/components/chart-of-accounts/',
  '/src/components/audit/',
  '/src/pages/journal-page.tsx',
  '/src/pages/journal-detail-page.tsx',
  '/src/pages/chart-of-accounts-page.tsx',
  '/src/pages/account-detail-page.tsx',
  '/src/pages/audit-trail-page.tsx',
  '/src/pages/trial-balance-report-page.tsx',
  // The guard's own fixtures and every other test file: a test that names
  // a Tier 1 term is naming it in order to check it.
  '.test.ts',
];

function isAccountingOnlySource(path: string): boolean {
  return ACCOUNTING_ONLY_SOURCES.some((fragment) => path.includes(fragment));
}

/**
 * Toast copy that leaks, in files outside this workstream's ownership.
 * Keyed by the offending string so a rewrite stops matching and any *other*
 * leaking toast in the same file still fails.
 */
const KNOWN_TOAST_LEAKS: Record<string, string> = {};

describe('V-01 in toast copy (§13.3 names notifications explicitly)', () => {
  const offenders: { file: string; text: string; terms: string[] }[] = [];
  for (const [path, source] of Object.entries(SOURCES)) {
    if (isAccountingOnlySource(path)) continue;
    for (const text of parseToastCopy(source)) {
      if (text in KNOWN_TOAST_LEAKS) continue;
      const terms = findTier1Terms(text);
      if (terms.length > 0) offenders.push({ file: path, text, terms });
    }
  }

  it('no toast a Simple-mode user can trigger says a Tier 1 word', () => {
    expect(
      offenders.map((o) => `${o.file}: ${JSON.stringify(o.text)} → ${o.terms.join(', ')}`),
    ).toEqual([]);
  });

  it('actually read the product — the glob and the parser are not silently empty', () => {
    // Without this, the test above passes just as well on zero files.
    const total = Object.values(SOURCES).reduce(
      (sum, source) => sum + parseToastCopy(source).length,
      0,
    );
    expect(total).toBeGreaterThan(30);
  });
});

/**
 * ══════════════════════════════════════════════════════════════════════
 *  R-09 / TR-VER-02 — every new check, watched failing.
 * ══════════════════════════════════════════════════════════════════════
 *
 * A guard nobody has seen fail is a guard nobody knows is running, and this
 * file is the one that most needs the demonstration: the whole reason it is
 * being rewritten is that four of its checks were passing for structural
 * reasons rather than because the product was clean.
 */
describe('the new checks can fail', () => {
  it('the data-state harness reaches the empty branch, not the loading skeleton three times', async () => {
    // The old file could only ever render the error branch. This asserts
    // the three states are genuinely three different screens.
    stubFetch('loading');
    const loading = renderScreen(
      SIMPLE_SCREENS.find((s) => s.route === 'timeline')!,
      'SIMPLE',
    );
    const loadingText = loading.container.textContent ?? '';
    loading.unmount();

    stubFetch('empty');
    const empty = renderScreen(
      SIMPLE_SCREENS.find((s) => s.route === 'timeline')!,
      'SIMPLE',
    );
    await settle(empty.queryClient);
    const emptyText = empty.container.textContent ?? '';
    empty.unmount();

    stubFetch('loaded');
    const loaded = renderScreen(
      SIMPLE_SCREENS.find((s) => s.route === 'timeline')!,
      'SIMPLE',
    );
    await settle(loaded.queryClient);
    const loadedText = loaded.container.textContent ?? '';

    expect(emptyText).toContain('No activity yet');
    expect(loadingText).not.toContain('No activity yet');
    expect(loadedText).not.toContain('No activity yet');
  });

  it('the empty branch is where the guard caught a real leak, and it still would', () => {
    // The Timeline empty state reads "Once you post income, expenses, or
    // money movements…". It is allowlisted above against its owner, so
    // this asserts the *detection*, which is the part that belongs here.
    expect(findTier1Terms("Once you post income, they'll show up here.")).toContain('posting');
  });

  it('the overlay walk sees portal content, which `container` never would', () => {
    const { container } = renderOverlay(
      {
        module: '/fixture/leaky-dialog.tsx',
        name: 'A deliberately leaking dialog',
        element: () => <CreateClientDialog open onOpenChange={noop} />,
      },
      'SIMPLE',
    );
    // The dialog's own markup is in the portal, not under `container` —
    // which is exactly why walking `container` had never checked a dialog.
    expect(container.querySelector('[role="dialog"]')).toBeNull();
    expect(document.body.querySelector('[role="dialog"]')).not.toBeNull();
  });

  it('the route-coverage check fails on a route that is added and not guarded', () => {
    const tree = '<Route path="reports/cash-flow" element={<CashFlowPage />} />';
    expect(uncovered(parseDeclaredRoutes(tree), new Set(), {})).toEqual(['reports/cash-flow']);
    // …and passes once it is covered, so it is testing the rule and not the
    // parser.
    expect(uncovered(parseDeclaredRoutes(tree), new Set(['reports/cash-flow']), {})).toEqual([]);
  });

  it('the route parser reads the real tree and not an empty string', () => {
    expect(parseDeclaredRoutes(routesSource)).toContain('journal/new');
  });

  it('the overlay-coverage check fails on a dialog that is added and never opened', () => {
    expect(uncovered(['/src/components/x/new-thing-dialog.tsx'], new Set(), {})).toEqual([
      '/src/components/x/new-thing-dialog.tsx',
    ]);
  });

  it('the toast sweep fails on a toast that says a Tier 1 word', () => {
    const source = "notifyError('Posting failed', 'The ledger rejected this entry.');";
    const copy = parseToastCopy(source);
    expect(copy).toEqual(['Posting failed', 'The ledger rejected this entry.']);
    expect(copy.flatMap((text) => findTier1Terms(text))).toContain('ledger');
  });

  it('the toast sweep leaves a clean toast alone', () => {
    const source = "notifySuccess('Saved', 'Your expense is recorded.');";
    expect(parseToastCopy(source).flatMap((text) => findTier1Terms(text))).toEqual([]);
  });

  it('the guard catches a rendered GL code, which it did not before', () => {
    // Fully covered in `tier1-terms.test.ts`; asserted here too because
    // this is the file whose screens render account pickers.
    expect(findTier1Terms('Office Expenses (6900)')).toContain('account code or number');
  });
});
