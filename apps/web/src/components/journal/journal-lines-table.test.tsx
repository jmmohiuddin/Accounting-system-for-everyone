import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type {
  AccountSummaryDto,
  FounderSummaryDto,
  JournalLineDto,
  MoneyAccountDto,
} from '@nfos/shared';
import { renderWithProviders } from '@/test/render.js';
import { LearningProvider } from '@/components/learning';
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
  systemRole: null,
  liquidityClass: null,
  incomeStatementClass: null,
  cashFlowClass: null,
  parentAccountId: null,
  isContra: false,
  contraOfAccountId: null,
  isSystem: false,
  normalBalance: 'DEBIT',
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

    renderWithProviders(
      <LearningProvider mode="accounting">
        <JournalLinesTable lines={LINES} />
      </LearningProvider>,
    );

    await waitFor(() =>
      expect(screen.getByText('Tooling & Subscriptions (6200)')).toBeInTheDocument(),
    );
    expect(screen.getAllByText('Main Bank').length).toBe(2);
    // Appears twice by design: line 1's debit and line 2's credit are the
    // same balancing figure in this fixture.
    expect(screen.getAllByText('৳ 50.00').length).toBe(2);
  });

  /**
   * V-01/§13.3: "debit" and "credit" are Tier 1 — hard-banned in Simple mode,
   * no exceptions — and V-01b says banned content is removed from the DOM
   * rather than dimmed. There is also no honest paraphrase of the two column
   * headings, because a debit RAISES an expense and LOWERS a liability: "in /
   * out" would be wrong for half the chart of accounts. So Simple mode shows a
   * different column rather than a mistranslated one, and the direction comes
   * from the account's own `normalBalance` as the API sent it — nothing here
   * works out what an account means.
   */
  it('speaks no Tier 1 vocabulary in Simple mode, and says which way each line moved instead', async () => {
    listAccountsMock.mockResolvedValue([ACCOUNT]);
    listMoneyAccountsMock.mockResolvedValue([MONEY_ACCOUNT]);
    listFoundersMock.mockResolvedValue([FOUNDER]);

    const { container } = renderWithProviders(<JournalLinesTable lines={LINES} />);

    // A debit on a DEBIT-normal account raised it.
    await waitFor(() => expect(screen.getByText('Up ৳ 50.00')).toBeInTheDocument());
    expect(screen.getByText('Tooling & Subscriptions')).toBeInTheDocument();

    const visible = (container.textContent ?? '').toLowerCase();
    for (const banned of ['debit', 'credit', '6200']) {
      expect(visible, `the lines table leaks "${banned}" in Simple mode`).not.toContain(banned);
    }
  });

  it('shows the figure with no claim about direction when the account is unknown', async () => {
    listAccountsMock.mockResolvedValue([]);
    listMoneyAccountsMock.mockResolvedValue([]);
    listFoundersMock.mockResolvedValue([]);

    renderWithProviders(<JournalLinesTable lines={[LINES[0]!]} />);

    // Guessing which way an unresolved account moved would be a guess about
    // someone's books.
    await waitFor(() => expect(screen.getByText('৳ 50.00')).toBeInTheDocument());
    expect(screen.queryByText(/^(Up|Down) /)).not.toBeInTheDocument();
  });

  it('falls back to the raw id when an account cannot be resolved (never hides the row)', async () => {
    listAccountsMock.mockResolvedValue([]);
    listMoneyAccountsMock.mockResolvedValue([]);
    listFoundersMock.mockResolvedValue([]);

    renderWithProviders(<JournalLinesTable lines={[LINES[0]!]} />);

    await waitFor(() => expect(screen.getByText('a1')).toBeInTheDocument());
  });
});
