import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { AccountSummaryDto } from '@nfos/shared';
import { NotificationProvider } from '@/providers';
import { ACCOUNT_TYPES, ACCOUNT_TYPE_LABEL } from '@/lib/account-type.js';
import { makeAccount } from '@/test/account-fixture.js';
import { ChartOfAccountsPage } from './chart-of-accounts-page.js';

const {
  listAccountsMock,
  listFoundersMock,
  createAccountMock,
  updateAccountMock,
  archiveAccountMock,
  unarchiveAccountMock,
  suggestNextAccountCodeMock,
} = vi.hoisted(() => ({
  listAccountsMock: vi.fn(),
  listFoundersMock: vi.fn(),
  createAccountMock: vi.fn(),
  updateAccountMock: vi.fn(),
  archiveAccountMock: vi.fn(),
  unarchiveAccountMock: vi.fn(),
  suggestNextAccountCodeMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    accountsApi: {
      listAccounts: listAccountsMock,
      createAccount: createAccountMock,
      updateAccount: updateAccountMock,
      archiveAccount: archiveAccountMock,
      unarchiveAccount: unarchiveAccountMock,
      suggestNextAccountCode: suggestNextAccountCodeMock,
    },
    foundersApi: { listFounders: listFoundersMock },
  };
});

function account(overrides: Partial<AccountSummaryDto> = {}): AccountSummaryDto {
  return makeAccount(overrides);
}

/** The one shape the SDK throws for every non-2xx (api/errors.ts). Built by
 * hand here rather than by standing up a server, so a test can state the
 * service's exact refusal sentence and assert the page shows that sentence
 * and not a paraphrase of it. */
async function apiError(message: string, status = 409) {
  const { ApiError } = await vi.importActual<typeof import('@/api')>('@/api');
  return new ApiError({ error: { code: 'CONFLICT', message, requestId: 'req-1' } }, status);
}

/** The Chart of Accounts filter bar carries its own "Type" and "Status"
 * labels, so an unscoped `getByLabelText` reaches the wrong control the
 * moment a dialog opens. Every dialog assertion is scoped through this. */
function dialog() {
  return within(screen.getByRole('dialog'));
}

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <NotificationProvider>
        <MemoryRouter initialEntries={['/chart-of-accounts']}>
          <ChartOfAccountsPage />
        </MemoryRouter>
      </NotificationProvider>
    </QueryClientProvider>,
  );
}

describe('ChartOfAccountsPage', () => {
  it('renders a row per account once the list resolves', async () => {
    listFoundersMock.mockResolvedValue([]);
    listAccountsMock.mockResolvedValue([account()]);
    renderPage();

    await waitFor(() => expect(screen.getByText('Tooling & Subscriptions')).toBeInTheDocument());
  });

  it('shows the empty state (no filters bar) when there are no accounts at all', async () => {
    listFoundersMock.mockResolvedValue([]);
    listAccountsMock.mockResolvedValue([]);
    renderPage();

    await waitFor(() => expect(screen.getByText('No accounts found')).toBeInTheDocument());
    expect(screen.queryByLabelText('Search')).not.toBeInTheDocument();
  });

  it('defaults to hiding archived accounts (Status: Active)', async () => {
    listFoundersMock.mockResolvedValue([]);
    listAccountsMock.mockResolvedValue([
      account(),
      account({
        id: 'a2',
        code: '6299',
        name: 'Discontinued Category',
        archivedAt: '2026-01-01T00:00:00.000Z',
      }),
    ]);
    renderPage();

    await waitFor(() => expect(screen.getByText('Tooling & Subscriptions')).toBeInTheDocument());
    expect(screen.queryByText('Discontinued Category')).not.toBeInTheDocument();
  });

  it('search narrows the visible list by name or code', async () => {
    listFoundersMock.mockResolvedValue([]);
    listAccountsMock.mockResolvedValue([
      account(),
      account({ id: 'a2', code: '4000', name: 'Client Revenue', type: 'REVENUE' }),
    ]);
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Tooling & Subscriptions')).toBeInTheDocument());
    await user.type(screen.getByLabelText('Search'), '4000');

    expect(screen.queryByText('Tooling & Subscriptions')).not.toBeInTheDocument();
    expect(screen.getByText('Client Revenue')).toBeInTheDocument();
  });

  it('type filter narrows the visible list', async () => {
    listFoundersMock.mockResolvedValue([]);
    listAccountsMock.mockResolvedValue([
      account(),
      account({ id: 'a2', code: '4000', name: 'Client Revenue', type: 'REVENUE' }),
    ]);
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Client Revenue')).toBeInTheDocument());
    await user.selectOptions(screen.getByLabelText('Type'), 'Revenue');

    expect(screen.queryByText('Tooling & Subscriptions')).not.toBeInTheDocument();
    expect(screen.getByText('Client Revenue')).toBeInTheDocument();
  });

  it('no hierarchy or tree control is rendered — the table is flat', async () => {
    listFoundersMock.mockResolvedValue([]);
    listAccountsMock.mockResolvedValue([account()]);
    renderPage();

    await waitFor(() => expect(screen.getByText('Tooling & Subscriptions')).toBeInTheDocument());
    expect(screen.queryByRole('treegrid')).not.toBeInTheDocument();
    expect(screen.queryByRole('tree')).not.toBeInTheDocument();
  });

  // ── FR-10: adding an account ─────────────────────────────────────────

  it('FR-10: the suggested code comes from the server, never from the browser', async () => {
    listFoundersMock.mockResolvedValue([]);
    // A chart whose only EXPENSE code is 6200. A client that "helpfully"
    // stepped from what it can see would offer 6210; the service's own block
    // walk starts at 5100. Only one of those two numbers can be produced by
    // this page, and the assertion is that it is the server's.
    listAccountsMock.mockResolvedValue([account()]);
    suggestNextAccountCodeMock.mockResolvedValue({ code: '5100' });
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Tooling & Subscriptions')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: /Add account/ }));
    await user.selectOptions(dialog().getByLabelText('Account type'), 'Expense');

    await waitFor(() => expect(dialog().getByLabelText('Code')).toHaveValue('5100'));
    expect(suggestNextAccountCodeMock).toHaveBeenCalledWith('EXPENSE');
  });

  it('a code the user types is kept — the suggestion is only a suggestion', async () => {
    listFoundersMock.mockResolvedValue([]);
    listAccountsMock.mockResolvedValue([account()]);
    suggestNextAccountCodeMock.mockResolvedValue({ code: '5100' });
    createAccountMock.mockResolvedValue(account({ id: 'new', code: '5555', name: 'Courier' }));
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Tooling & Subscriptions')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: /Add account/ }));
    await user.selectOptions(dialog().getByLabelText('Account type'), 'Expense');
    await waitFor(() => expect(dialog().getByLabelText('Code')).toHaveValue('5100'));

    await user.clear(dialog().getByLabelText('Code'));
    await user.type(dialog().getByLabelText('Code'), '5555');
    await user.type(dialog().getByLabelText('Name'), 'Courier');
    await user.click(dialog().getByRole('button', { name: 'Add account' }));

    await waitFor(() =>
      expect(createAccountMock).toHaveBeenCalledWith(
        expect.objectContaining({ code: '5555', name: 'Courier', type: 'EXPENSE' }),
      ),
    );
  });

  it("renders the service's own refusal when a create is rejected, not a generic failure", async () => {
    listFoundersMock.mockResolvedValue([]);
    listAccountsMock.mockResolvedValue([account()]);
    suggestNextAccountCodeMock.mockResolvedValue({ code: '5100' });
    createAccountMock.mockRejectedValue(await apiError('Account code 5100 is already in use'));
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Tooling & Subscriptions')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: /Add account/ }));
    await user.selectOptions(dialog().getByLabelText('Account type'), 'Expense');
    await user.type(dialog().getByLabelText('Name'), 'Courier');
    await user.click(dialog().getByRole('button', { name: 'Add account' }));

    await waitFor(() =>
      expect(screen.getByText('Account code 5100 is already in use')).toBeInTheDocument(),
    );
  });

  // ── FR-13: declaring a contra pairing ────────────────────────────────

  it('FR-13: a contra account is saved with the account it offsets', async () => {
    listFoundersMock.mockResolvedValue([]);
    const equipment = account({ id: 'eq', code: '1500', name: 'Equipment', type: 'ASSET' });
    listAccountsMock.mockResolvedValue([equipment]);
    suggestNextAccountCodeMock.mockResolvedValue({ code: '1100' });
    createAccountMock.mockResolvedValue(
      account({ id: 'ad', code: '1510', name: 'Accumulated Depreciation', type: 'ASSET' }),
    );
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Equipment')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: /Add account/ }));
    await user.selectOptions(dialog().getByLabelText('Account type'), 'Asset');
    await user.type(dialog().getByLabelText('Name'), 'Accumulated Depreciation');
    await user.click(dialog().getByLabelText('This account offsets another one'));
    await user.selectOptions(dialog().getByLabelText('Offsets'), 'eq');
    await user.click(dialog().getByRole('button', { name: 'Add account' }));

    await waitFor(() =>
      expect(createAccountMock).toHaveBeenCalledWith(
        expect.objectContaining({ isContra: true, contraOfAccountId: 'eq' }),
      ),
    );
  });

  it('FR-13: a contra row names its companion, because it is unreadable alone', async () => {
    listFoundersMock.mockResolvedValue([]);
    listAccountsMock.mockResolvedValue([
      account({ id: 'eq', code: '1500', name: 'Equipment', type: 'ASSET' }),
      account({
        id: 'ad',
        code: '1510',
        name: 'Accumulated Depreciation',
        type: 'ASSET',
        isContra: true,
        contraOfAccountId: 'eq',
      }),
    ]);
    renderPage();

    await waitFor(() => expect(screen.getByText('Offsets 1500 Equipment')).toBeInTheDocument());
  });

  // ── FR-14: statement placement ───────────────────────────────────────

  it('FR-14: the table states where each account lands on the statements', async () => {
    listFoundersMock.mockResolvedValue([]);
    listAccountsMock.mockResolvedValue([
      account({
        code: '1100',
        name: 'Cash',
        type: 'ASSET',
        liquidityClass: 'CURRENT',
        cashFlowClass: 'OPERATING',
      }),
    ]);
    renderPage();

    await waitFor(() => expect(screen.getByText('Cash')).toBeInTheDocument());
    expect(screen.getByText(/Balance Sheet:/)).toBeInTheDocument();
    expect(screen.getByText(/Cash Flow Statement:/)).toBeInTheDocument();
  });

  it('an unclassified account says so rather than showing three blanks', async () => {
    listFoundersMock.mockResolvedValue([]);
    listAccountsMock.mockResolvedValue([account()]);
    renderPage();

    await waitFor(() => expect(screen.getByText('Not classified')).toBeInTheDocument());
  });

  it('FR-14: a placement change is sent as the classification the user picked', async () => {
    listFoundersMock.mockResolvedValue([]);
    const cash = account({ id: 'c1', code: '1100', name: 'Cash', type: 'ASSET' });
    listAccountsMock.mockResolvedValue([cash]);
    updateAccountMock.mockResolvedValue({ ...cash, liquidityClass: 'NON_CURRENT' });
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Cash')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Edit Cash' }));
    await user.selectOptions(dialog().getByLabelText('Balance Sheet section'), 'NON_CURRENT');
    await user.click(dialog().getByRole('button', { name: 'Save changes' }));

    await waitFor(() =>
      expect(updateAccountMock).toHaveBeenCalledWith(
        'c1',
        expect.objectContaining({ liquidityClass: 'NON_CURRENT' }),
      ),
    );
  });

  it('type is not editable, and the form says why rather than showing a dead control', async () => {
    listFoundersMock.mockResolvedValue([]);
    listAccountsMock.mockResolvedValue([account({ id: 'c1', code: '1100', name: 'Cash' })]);
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Cash')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Edit Cash' }));

    expect(dialog().queryByLabelText('Account type')).not.toBeInTheDocument();
    expect(dialog().getByText(/normal balance/i)).toBeInTheDocument();
  });

  // ── FR-12: retiring, and the three refusals ──────────────────────────

  it('FR-12: a refusal over a balance is shown with the balance the service stated', async () => {
    listFoundersMock.mockResolvedValue([]);
    listAccountsMock.mockResolvedValue([account({ id: 'c1', code: '1100', name: 'Cash' })]);
    archiveAccountMock.mockRejectedValue(
      await apiError(
        'Cash still holds a balance of 12500.00. Move that balance to another account first — ' +
          'retiring an account while it holds value would take it out of the chart while its ' +
          'value stayed in your books.',
      ),
    );
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Cash')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Retire Cash' }));
    await user.click(screen.getByRole('button', { name: 'Retire account' }));

    await waitFor(() =>
      expect(screen.getByText(/still holds a balance of 12500\.00/)).toBeInTheDocument(),
    );
  });

  it('a role-bound account still offers Retire, and the refusal names the role', async () => {
    listFoundersMock.mockResolvedValue([]);
    // The client CAN see `systemRole`, so it could hide the control. It must
    // not: the other two refusals — a balance, active subaccounts — are
    // invisible here, and hiding the one case the browser can guess would
    // teach the reader that a visible Retire always works.
    listAccountsMock.mockResolvedValue([
      account({ id: 'c1', code: '1100', name: 'Cash', systemRole: 'CASH', isSystem: true }),
    ]);
    archiveAccountMock.mockRejectedValue(
      await apiError(
        'Cash is the account this business uses for CASH, and the system posts to it ' +
          'automatically. Rename or renumber it freely, but it cannot be retired while it holds ' +
          'that role.',
      ),
    );
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Cash')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Retire Cash' }));
    await user.click(screen.getByRole('button', { name: 'Retire account' }));

    await waitFor(() =>
      expect(screen.getByText(/cannot be retired while it holds that role/)).toBeInTheDocument(),
    );
  });

  it('a refusal over active subaccounts states how many', async () => {
    listFoundersMock.mockResolvedValue([]);
    listAccountsMock.mockResolvedValue([account({ id: 'c1', code: '5000', name: 'Overheads' })]);
    archiveAccountMock.mockRejectedValue(
      await apiError('Overheads still has 3 active subaccount(s). Retire or reassign them first.'),
    );
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Overheads')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Retire Overheads' }));
    await user.click(screen.getByRole('button', { name: 'Retire account' }));

    await waitFor(() =>
      expect(screen.getByText(/still has 3 active subaccount\(s\)/)).toBeInTheDocument(),
    );
  });

  it('an archived account offers a way back, not a second Retire', async () => {
    listFoundersMock.mockResolvedValue([]);
    listAccountsMock.mockResolvedValue([
      account({
        id: 'c1',
        code: '6299',
        name: 'Old Category',
        archivedAt: '2026-01-01T00:00:00.000Z',
      }),
    ]);
    unarchiveAccountMock.mockResolvedValue(
      account({ id: 'c1', code: '6299', name: 'Old Category' }),
    );
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByLabelText('Status')).toBeInTheDocument());
    await user.selectOptions(screen.getByLabelText('Status'), 'archived');

    expect(screen.queryByRole('button', { name: 'Retire Old Category' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Bring back Old Category' }));
    await user.click(screen.getByRole('button', { name: 'Bring it back' }));

    await waitFor(() => expect(unarchiveAccountMock).toHaveBeenCalledWith('c1'));
  });

  // ── The type list is the enum's, not this screen's ───────────────────

  it('offers exactly the account types the shared enum declares — no local list', async () => {
    // `AccountType.OTHER` was retired (3900 to EQUITY, 7100/7200/7300 to
    // REVENUE). Nothing in this screen was edited for that, because nothing
    // in it spells the types out: the picker is built from
    // `ACCOUNT_TYPES`. This test is what notices if someone re-hardcodes
    // them — and the explicit "Other" assertion is what notices if the
    // retired member creeps back into a picker while the enum stays clean.
    listFoundersMock.mockResolvedValue([]);
    listAccountsMock.mockResolvedValue([account()]);
    suggestNextAccountCodeMock.mockResolvedValue({ code: '5100' });
    const user = userEvent.setup();
    renderPage();
    await waitFor(() => expect(screen.getByText('Tooling & Subscriptions')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: /Add account/ }));

    const offered = within(dialog().getByLabelText('Account type'))
      .getAllByRole('option')
      .map((o) => (o as HTMLOptionElement).value)
      .filter((value) => value !== '');
    expect(offered).toEqual(ACCOUNT_TYPES);
    expect(dialog().queryByRole('option', { name: 'Other' })).not.toBeInTheDocument();
    expect(Object.values(ACCOUNT_TYPE_LABEL)).not.toContain('Other');
  });

  it('the retired clearing account now reads as Equity, and still names its role', async () => {
    // 3900 moved from the retired OTHER type to EQUITY. This screen does not
    // group by type — it is a flat table with a type column and a type
    // filter — so nothing is re-filed under a new heading; the badge simply
    // tells the truth. The role stays on the row, because the role is what
    // the engine actually resolves and what a later refusal will name.
    listFoundersMock.mockResolvedValue([]);
    listAccountsMock.mockResolvedValue([
      account({
        id: 'clearing',
        code: '3900',
        name: 'P&L Summary',
        type: 'EQUITY',
        systemRole: 'INCOME_SUMMARY',
        isSystem: true,
      }),
    ]);
    renderPage();

    await waitFor(() => expect(screen.getByText('P&L Summary')).toBeInTheDocument());
    // Scoped to the table: "Equity" is also one of the filter bar's options.
    const table = within(screen.getByRole('table'));
    expect(table.getByText('Equity')).toBeInTheDocument();
    expect(table.getByText(/Income summary/)).toBeInTheDocument();
  });

  // ── A-06 ─────────────────────────────────────────────────────────────

  it('A-06: the table has a caption and column headers with scope', async () => {
    listFoundersMock.mockResolvedValue([]);
    listAccountsMock.mockResolvedValue([account()]);
    const { container } = renderPage();

    await waitFor(() => expect(screen.getByText('Tooling & Subscriptions')).toBeInTheDocument());
    expect(container.querySelector('caption')).not.toBeNull();
    const headers = within(screen.getByRole('table')).getAllByRole('columnheader');
    expect(headers.length).toBeGreaterThan(0);
    for (const header of headers) {
      expect(header).toHaveAttribute('scope', 'col');
    }
  });
});
