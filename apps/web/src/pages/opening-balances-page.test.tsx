import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { MoneyAccountDto } from '@nfos/shared';
import { ModeProvider, describeTier1Violations, findTier1Violations } from '@/mode';
import { makeAccount } from '@/test/account-fixture.js';
import { OpeningBalancesPage, toWireAmount } from './opening-balances-page.js';

const { listAccountsMock, listMoneyAccountsMock } = vi.hoisted(() => ({
  listAccountsMock: vi.fn(),
  listMoneyAccountsMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    accountsApi: { listAccounts: listAccountsMock },
    moneyAccountsApi: { listMoneyAccounts: listMoneyAccountsMock },
  };
});

const { previewMock, postMock, suspenseMock } = vi.hoisted(() => ({
  previewMock: vi.fn(),
  postMock: vi.fn(),
  suspenseMock: vi.fn(),
}));
vi.mock('@/api/endpoints/opening-balances.js', () => ({
  previewOpeningBalances: previewMock,
  postOpeningBalances: postMock,
  getOpeningBalanceSuspense: suspenseMock,
}));

const CASH = makeAccount({ id: 'cash', code: '1100', name: 'Cash', type: 'ASSET' });
const OWNER = makeAccount({
  id: 'owner',
  code: '3100',
  name: "Owner's Capital",
  type: 'EQUITY',
  normalBalance: 'CREDIT',
});

const MONEY_ACCOUNTS: MoneyAccountDto[] = [
  { id: 'm1', type: 'CASH', name: 'Shop till', balance: '0.00', archivedAt: null },
];

/** The service's exact sentence when a migration does not add up
 * (`opening-balance.service.ts:113`). Copied verbatim, because the point of
 * the assertion is that this page shows the sentence rather than a
 * paraphrase of it. */
const UNRESOLVED_TASK =
  'Your opening balances were off by 5000.00. That amount is sitting in Opening Balance Suspense ' +
  'until you find what it belongs to. Your books balance in the meantime, but this needs ' +
  'resolving before you rely on a Balance Sheet.';

function renderPage(mode: 'SIMPLE' | 'ACCOUNTING' = 'SIMPLE') {
  listAccountsMock.mockResolvedValue([CASH, OWNER]);
  listMoneyAccountsMock.mockResolvedValue(MONEY_ACCOUNTS);
  suspenseMock.mockResolvedValue({ balance: '0.00', resolved: true });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/opening-balances']}>
        <ModeProvider initialMode={mode}>
          <OpeningBalancesPage />
        </ModeProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** Walks the wizard as a user does: pick the date, fill one figure, ask for
 * the check. Returns the userEvent instance so a test can carry on. */
async function fillToCheck(
  user: ReturnType<typeof userEvent.setup>,
  { amount = '52,000', account = 'Cash' } = {},
) {
  await waitFor(() => expect(screen.getByLabelText('Last day of your old records')).toBeEnabled());
  await user.type(screen.getByLabelText('Last day of your old records'), '2026-08-31');
  await user.click(screen.getByRole('button', { name: 'Next' }));

  await waitFor(() => expect(screen.getByLabelText('Category')).toBeInTheDocument());
  await user.selectOptions(screen.getByLabelText('Category'), account);
  await user.type(screen.getByLabelText('Amount'), amount);
  await user.click(screen.getByRole('button', { name: 'Check these figures' }));
}

describe('OpeningBalancesPage', () => {
  it('AC-189: the check step writes nothing — it only asks what would happen', async () => {
    // `preview()` on the service takes no database at all. This is the one
    // screen where a whole prior history enters the books, so the reader
    // sees the arithmetic before any of it is committed.
    postMock.mockClear();
    previewMock.mockResolvedValue({
      totalDebit: '52000.00',
      totalCredit: '0.00',
      difference: '52000.00',
      balances: false,
      suspense: { side: 'CREDIT', amount: '52000.00' },
    });
    const user = userEvent.setup();
    renderPage();

    await fillToCheck(user);

    await waitFor(() => expect(previewMock).toHaveBeenCalled());
    expect(postMock).not.toHaveBeenCalled();
    expect(screen.getByText('Before anything is saved')).toBeInTheDocument();
  });

  it('F-06: what the reader types is sent in the fixed 2dp form the API accepts', async () => {
    previewMock.mockResolvedValue({
      totalDebit: '52000.00',
      totalCredit: '52000.00',
      difference: '0.00',
      balances: true,
      suspense: null,
    });
    const user = userEvent.setup();
    renderPage();

    await fillToCheck(user, { amount: '52,000' });

    await waitFor(() =>
      expect(previewMock).toHaveBeenCalledWith([{ accountId: 'cash', debit: '52000.00' }]),
    );
  });

  it('FR-06: a difference is named and explained, not hidden and not refused', async () => {
    previewMock.mockResolvedValue({
      totalDebit: '52000.00',
      totalCredit: '47000.00',
      difference: '5000.00',
      balances: false,
      suspense: { side: 'CREDIT', amount: '5000.00' },
    });
    const user = userEvent.setup();
    renderPage();

    await fillToCheck(user);

    await waitFor(() =>
      expect(screen.getByText('These two sides do not agree yet')).toBeInTheDocument(),
    );
    expect(screen.getByText(/৳ 5,000\.00 more on the/)).toBeInTheDocument();
    // The reason the difference is not folded into equity, said out loud.
    expect(screen.getByText(/not be quietly folded into your own share/)).toBeInTheDocument();
    // And the migration is still possible — refusing it would leave a
    // business with badly kept prior records no way in at all.
    expect(screen.getByRole('button', { name: 'Save these starting balances' })).toBeEnabled();
  });

  it("FR-06: the service's unresolved-task sentence is shown whole, and the screen is not a success", async () => {
    previewMock.mockResolvedValue({
      totalDebit: '52000.00',
      totalCredit: '47000.00',
      difference: '5000.00',
      balances: false,
      suspense: { side: 'CREDIT', amount: '5000.00' },
    });
    postMock.mockResolvedValue({
      totalDebit: '52000.00',
      totalCredit: '47000.00',
      difference: '5000.00',
      balances: false,
      suspense: { side: 'CREDIT', amount: '5000.00' },
      journalEntryId: 'je1',
      referenceNumber: 'OB-0001',
      unresolvedTask: UNRESOLVED_TASK,
    });
    const user = userEvent.setup();
    renderPage();

    await fillToCheck(user);
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Save these starting balances' })).toBeEnabled(),
    );
    await user.click(screen.getByRole('button', { name: 'Save these starting balances' }));

    await waitFor(() => expect(screen.getByText(UNRESOLVED_TASK)).toBeInTheDocument());
    // Unfinished business, stated as such. A tick and a "Done" here would
    // bury the one thing the reader still has to act on.
    expect(screen.getByText('Saved — with something still to sort out')).toBeInTheDocument();
  });

  it('a set that already agrees is saved without any of that', async () => {
    previewMock.mockResolvedValue({
      totalDebit: '52000.00',
      totalCredit: '52000.00',
      difference: '0.00',
      balances: true,
      suspense: null,
    });
    postMock.mockResolvedValue({
      totalDebit: '52000.00',
      totalCredit: '52000.00',
      difference: '0.00',
      balances: true,
      suspense: null,
      journalEntryId: 'je1',
      referenceNumber: 'OB-0002',
      unresolvedTask: null,
    });
    const user = userEvent.setup();
    renderPage();

    await fillToCheck(user);
    await waitFor(() => expect(screen.getByText('These two sides agree')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Save these starting balances' }));

    await waitFor(() =>
      expect(screen.getByText('Your starting balances are saved')).toBeInTheDocument(),
    );
    expect(screen.queryByText('What is still open')).not.toBeInTheDocument();
  });

  it('the entry is dated to the day the figures describe, not to today', async () => {
    previewMock.mockResolvedValue({
      totalDebit: '52000.00',
      totalCredit: '52000.00',
      difference: '0.00',
      balances: true,
      suspense: null,
    });
    postMock.mockResolvedValue({
      totalDebit: '52000.00',
      totalCredit: '52000.00',
      difference: '0.00',
      balances: true,
      suspense: null,
      journalEntryId: 'je1',
      referenceNumber: 'OB-0003',
      unresolvedTask: null,
    });
    const user = userEvent.setup();
    renderPage();

    await fillToCheck(user);
    await waitFor(() => expect(screen.getByText('These two sides agree')).toBeInTheDocument());
    // Restated before the reader commits, in words, so a mis-typed year is
    // caught here rather than a year later on a statement.
    expect(screen.getByText(/31 August 2026/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Save these starting balances' }));
    await waitFor(() =>
      expect(postMock).toHaveBeenCalledWith(expect.objectContaining({ asOfDate: '2026-08-31' })),
    );
  });

  it("renders the service's own rejection when the figures cannot be checked", async () => {
    postMock.mockClear();
    const { ApiError } = await vi.importActual<typeof import('@/api')>('@/api');
    previewMock.mockRejectedValue(
      new ApiError(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message:
              'Line 1: an opening balance cannot be negative. Put the amount on the other side instead.',
            requestId: 'r1',
          },
        },
        400,
      ),
    );
    const user = userEvent.setup();
    renderPage();

    await fillToCheck(user);

    await waitFor(() =>
      expect(screen.getByText(/an opening balance cannot be negative/)).toBeInTheDocument(),
    );
    expect(postMock).not.toHaveBeenCalled();
  });

  it('an unexplained balance left over from a past migration stays visible on arrival', async () => {
    listAccountsMock.mockResolvedValue([CASH, OWNER]);
    listMoneyAccountsMock.mockResolvedValue(MONEY_ACCOUNTS);
    suspenseMock.mockResolvedValue({ balance: '5000.00', resolved: false });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={['/opening-balances']}>
          <ModeProvider initialMode="SIMPLE">
            <OpeningBalancesPage />
          </ModeProvider>
        </MemoryRouter>
      </QueryClientProvider>,
    );

    await waitFor(() => expect(screen.getByText('Still to sort out')).toBeInTheDocument());
    expect(screen.getByText(/৳ 5,000\.00 of your starting figures/)).toBeInTheDocument();
  });

  it('N-01/N-02: the totals are a money column — right-aligned, tabular figures', async () => {
    previewMock.mockResolvedValue({
      totalDebit: '52000.00',
      totalCredit: '47000.00',
      difference: '5000.00',
      balances: false,
      suspense: { side: 'CREDIT', amount: '5000.00' },
    });
    const user = userEvent.setup();
    renderPage();

    await fillToCheck(user);
    await waitFor(() => expect(screen.getByText('Before anything is saved')).toBeInTheDocument());

    // Header and figures align together — a right-aligned column under a
    // left-aligned label is the failure N-02 exists to prevent.
    const header = screen.getByRole('columnheader', { name: 'Total' });
    expect(header.className).toContain('text-right');
    expect(header.className).toContain('tabular-nums');
    // The same figure appears in the per-figure table below, so scope the
    // cell lookup to the totals table this test is about.
    const totals = within(header.closest('table')!);
    const cell = totals.getByRole('cell', { name: '৳ 52,000.00' });
    expect(cell.className).toContain('text-right');
    expect(cell.className).toContain('tabular-nums');
  });

  it('§2.1: Simple mode never shows an account code; Accounting mode does', async () => {
    const user = userEvent.setup();
    const { unmount } = renderPage('SIMPLE');
    await waitFor(() =>
      expect(screen.getByLabelText('Last day of your old records')).toBeEnabled(),
    );
    await user.type(screen.getByLabelText('Last day of your old records'), '2026-08-31');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(screen.getByLabelText('Category')).toBeInTheDocument());
    expect(screen.getByRole('option', { name: 'Cash' })).toBeInTheDocument();
    expect(screen.queryByRole('option', { name: '1100 Cash' })).not.toBeInTheDocument();
    unmount();

    renderPage('ACCOUNTING');
    await waitFor(() =>
      expect(screen.getByLabelText('Last day of your old records')).toBeEnabled(),
    );
    await user.type(screen.getByLabelText('Last day of your old records'), '2026-08-31');
    await user.click(screen.getByRole('button', { name: 'Next' }));
    await waitFor(() => expect(screen.getByLabelText('Account')).toBeInTheDocument());
    expect(screen.getByRole('option', { name: '1100 Cash' })).toBeInTheDocument();
  });

  it('V-01: no Tier 1 term reaches a Simple-mode reader, at any step', async () => {
    // The two sides of the entry are the risk here: they are Debit and
    // Credit underneath, and a Simple-mode reader must never meet either
    // word — not in a picker, not in the check table, not in the summary of
    // what will happen.
    previewMock.mockResolvedValue({
      totalDebit: '52000.00',
      totalCredit: '47000.00',
      difference: '5000.00',
      balances: false,
      suspense: { side: 'CREDIT', amount: '5000.00' },
    });
    const user = userEvent.setup();
    const { container } = renderPage('SIMPLE');

    const sweep = () => {
      const violations = findTier1Violations(container);
      expect(violations, describeTier1Violations(violations)).toHaveLength(0);
    };

    await waitFor(() =>
      expect(screen.getByLabelText('Last day of your old records')).toBeEnabled(),
    );
    sweep();

    await fillToCheck(user);
    await waitFor(() =>
      expect(screen.getByText('These two sides do not agree yet')).toBeInTheDocument(),
    );
    sweep();
  });

  it('Accounting mode names the two sides the way an accountant expects', async () => {
    const user = userEvent.setup();
    renderPage('ACCOUNTING');
    await waitFor(() =>
      expect(screen.getByLabelText('Last day of your old records')).toBeEnabled(),
    );
    await user.type(screen.getByLabelText('Last day of your old records'), '2026-08-31');
    await user.click(screen.getByRole('button', { name: 'Next' }));

    await waitFor(() => expect(screen.getByLabelText('Which side is this?')).toBeInTheDocument());
    expect(screen.getByRole('option', { name: 'Debit' })).toBeInTheDocument();
    expect(screen.getByRole('option', { name: 'Credit' })).toBeInTheDocument();
  });
});

describe('toWireAmount', () => {
  // F-06: money inputs accept what people actually type. The conversion is
  // text only — no rounding, no arithmetic — so a figure the wire format
  // cannot carry goes to the backend unchanged and is refused there, rather
  // than being silently altered on its way out of the browser.
  it('accepts the separators people actually type', () => {
    expect(toWireAmount('52,000')).toBe('52000.00');
    expect(toWireAmount('৳52000')).toBe('52000.00');
    expect(toWireAmount('52 000')).toBe('52000.00');
    expect(toWireAmount('52000.5')).toBe('52000.50');
    expect(toWireAmount('52000.50')).toBe('52000.50');
  });

  it('never alters a figure it cannot represent — it passes it through to be refused', () => {
    expect(toWireAmount('52000.456')).toBe('52000.456');
    expect(toWireAmount('-100')).toBe('-100');
    expect(toWireAmount('abc')).toBe('abc');
  });
});
