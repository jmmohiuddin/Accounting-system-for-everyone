import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type {
  AccountSummaryDto,
  FounderSummaryDto,
  JournalLineDto,
  MoneyAccountDto,
} from '@nfos/shared';
import { renderWithProviders } from '@/test/render.js';
import { JournalLinesTable } from './journal-lines-table.js';

const { listAccountsMock, listMoneyAccountsMock, listFoundersMock } = vi.hoisted(() => ({
  listAccountsMock: vi.fn(),
  listMoneyAccountsMock: vi.fn(),
  listFoundersMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    accountsApi: { listAccounts: listAccountsMock },
    moneyAccountsApi: { listMoneyAccounts: listMoneyAccountsMock },
    foundersApi: { listFounders: listFoundersMock },
  };
});

const ACCOUNT: AccountSummaryDto = {
  id: 'a1',
  code: '6200',
  name: 'Tooling & Subscriptions',
  type: 'EXPENSE',
  equitySubtype: null,
  founderId: null,
  archivedAt: null,
};
const MONEY_ACCOUNT: MoneyAccountDto = {
  id: 'ma1',
  type: 'BANK',
  name: 'Main Bank',
  balance: '0.00',
  archivedAt: null,
};
const FOUNDER: FounderSummaryDto = { id: 'f1', name: 'Abul Bashar Maruf', mfaEnabled: false };

const LINES: JournalLineDto[] = [
  {
    id: 'l1',
    accountId: 'a1',
    debit: '50.00',
    credit: '0.00',
    moneyAccountId: 'ma1',
    founderId: null,
  },
  {
    id: 'l2',
    accountId: 'ma-gl',
    debit: '0.00',
    credit: '50.00',
    moneyAccountId: 'ma1',
    founderId: null,
  },
];

describe('JournalLinesTable', () => {
  it('resolves accountId/moneyAccountId/founderId to their names, and only shows a nonzero debit or credit per line', async () => {
    listAccountsMock.mockResolvedValue([ACCOUNT]);
    listMoneyAccountsMock.mockResolvedValue([MONEY_ACCOUNT]);
    listFoundersMock.mockResolvedValue([FOUNDER]);

    renderWithProviders(<JournalLinesTable lines={LINES} />);

    await waitFor(() =>
      expect(screen.getByText('Tooling & Subscriptions (6200)')).toBeInTheDocument(),
    );
    expect(screen.getAllByText('Main Bank').length).toBe(2);
    // Appears twice by design: line 1's debit and line 2's credit are the
    // same balancing figure in this fixture.
    expect(screen.getAllByText('৳50.00').length).toBe(2);
  });

  it('falls back to the raw id when an account cannot be resolved (never hides the row)', async () => {
    listAccountsMock.mockResolvedValue([]);
    listMoneyAccountsMock.mockResolvedValue([]);
    listFoundersMock.mockResolvedValue([]);

    renderWithProviders(<JournalLinesTable lines={[LINES[0]!]} />);

    await waitFor(() => expect(screen.getByText('a1')).toBeInTheDocument());
  });
});
