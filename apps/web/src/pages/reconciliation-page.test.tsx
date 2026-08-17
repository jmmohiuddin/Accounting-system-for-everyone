import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { MoneyAccountDto, StatementImportDto } from '@nfos/shared';
import { ReconciliationPage } from './reconciliation-page.js';
import { ModeProvider } from '@/mode';

const { listMoneyAccountsMock, listForMoneyAccountMock, importStatementMock } = vi.hoisted(() => ({
  listMoneyAccountsMock: vi.fn(),
  listForMoneyAccountMock: vi.fn(),
  importStatementMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    moneyAccountsApi: { listMoneyAccounts: listMoneyAccountsMock },
    reconciliationApi: {
      listForMoneyAccount: listForMoneyAccountMock,
      importStatement: importStatementMock,
    },
  };
});

function account(overrides: Partial<MoneyAccountDto> = {}): MoneyAccountDto {
  return {
    id: 'ma1',
    type: 'BANK',
    name: 'Main Bank',
    balance: '1000.00',
    archivedAt: null,
    ...overrides,
  };
}

function statementImport(overrides: Partial<StatementImportDto> = {}): StatementImportDto {
  return {
    id: 'import-1',
    moneyAccountId: 'ma1',
    periodStart: '2026-07-01T00:00:00.000Z',
    periodEnd: '2026-07-31T00:00:00.000Z',
    openingBalance: '0.00',
    closingBalance: '500.00',
    fileName: 'july.csv',
    status: 'IN_PROGRESS',
    completedAt: null,
    importedByFounderId: 'f1',
    createdAt: '2026-07-01T00:00:00.000Z',
    ...overrides,
  };
}

/** Rendered in Accounting mode: this suite was written against the
 * Accounting-mode wording, and Document 8 M-05 keeps both modes on the same
 * route, so the mode is the only thing that has to be stated. Simple-mode
 * vocabulary for this screen is covered by
 * `src/mode/simple-mode-vocabulary.test.tsx`. */
function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ModeProvider initialMode="ACCOUNTING">
        <MemoryRouter initialEntries={['/reconciliation']}>
          <ReconciliationPage />
        </MemoryRouter>
      </ModeProvider>
    </QueryClientProvider>,
  );
}

describe('ReconciliationPage', () => {
  it('shows the import form and past reconciliations only after a Money Location is picked', async () => {
    listMoneyAccountsMock.mockResolvedValue([account()]);
    listForMoneyAccountMock.mockResolvedValue([]);
    const user = userEvent.setup();
    renderPage();

    expect(screen.queryByText('Import a statement (CSV)')).not.toBeInTheDocument();

    await waitFor(() => expect(screen.getByText('Main Bank')).toBeInTheDocument());
    await user.selectOptions(screen.getByLabelText('Money Location'), 'ma1');

    await waitFor(() => expect(screen.getByText('Import a statement (CSV)')).toBeInTheDocument());
  });

  it('lists past reconciliations with their status badge', async () => {
    listMoneyAccountsMock.mockResolvedValue([account()]);
    listForMoneyAccountMock.mockResolvedValue([
      statementImport({ status: 'COMPLETED' }),
      statementImport({ id: 'import-2', status: 'IN_PROGRESS' }),
    ]);
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Main Bank')).toBeInTheDocument());
    await user.selectOptions(screen.getByLabelText('Money Location'), 'ma1');

    await waitFor(() => expect(screen.getByText('Reconciled')).toBeInTheDocument());
    expect(screen.getByText('In progress')).toBeInTheDocument();
  });

  it('shows the empty state when no statement has ever been imported for this account', async () => {
    listMoneyAccountsMock.mockResolvedValue([account()]);
    listForMoneyAccountMock.mockResolvedValue([]);
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Main Bank')).toBeInTheDocument());
    await user.selectOptions(screen.getByLabelText('Money Location'), 'ma1');

    await waitFor(() => expect(screen.getByText('No statements imported yet')).toBeInTheDocument());
  });
});
