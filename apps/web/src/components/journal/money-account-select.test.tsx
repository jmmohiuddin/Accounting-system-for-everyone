import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { MoneyAccountDto } from '@nfos/shared';
import { renderWithProviders } from '@/test/render.js';
import { MoneyAccountSelect } from './money-account-select.js';

const { listMoneyAccountsMock } = vi.hoisted(() => ({
  listMoneyAccountsMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return { ...actual, moneyAccountsApi: { listMoneyAccounts: listMoneyAccountsMock } };
});

function account(overrides: Partial<MoneyAccountDto> = {}): MoneyAccountDto {
  return {
    id: 'ma1',
    type: 'BANK',
    name: 'Main Bank',
    balance: '0.00',
    archivedAt: null,
    ...overrides,
  };
}

describe('MoneyAccountSelect', () => {
  it('lists every Money Location by name once loaded', async () => {
    listMoneyAccountsMock.mockResolvedValue([
      account(),
      account({ id: 'ma2', name: 'Petty Cash' }),
    ]);
    renderWithProviders(<MoneyAccountSelect id="x" value="" onChange={vi.fn()} />);

    await waitFor(() => expect(screen.getByText('Main Bank')).toBeInTheDocument());
    expect(screen.getByText('Petty Cash')).toBeInTheDocument();
  });

  it('excludes the given account id (Transfer\'s "to" field can\'t match "from")', async () => {
    listMoneyAccountsMock.mockResolvedValue([
      account(),
      account({ id: 'ma2', name: 'Petty Cash' }),
    ]);
    renderWithProviders(<MoneyAccountSelect id="x" value="" onChange={vi.fn()} excludeId="ma1" />);

    await waitFor(() => expect(screen.getByText('Petty Cash')).toBeInTheDocument());
    expect(screen.queryByText('Main Bank')).not.toBeInTheDocument();
  });

  it('the placeholder option is disabled by default (a posting form must not silently submit empty)', async () => {
    listMoneyAccountsMock.mockResolvedValue([account()]);
    renderWithProviders(<MoneyAccountSelect id="x" value="" onChange={vi.fn()} />);

    await waitFor(() => expect(screen.getByText('Main Bank')).toBeInTheDocument());
    const placeholder = screen.getByText('Select a Money Location…') as HTMLOptionElement;
    expect(placeholder.disabled).toBe(true);
  });

  it('the placeholder option is selectable when allowEmpty is set (filter usage)', async () => {
    listMoneyAccountsMock.mockResolvedValue([account()]);
    renderWithProviders(
      <MoneyAccountSelect
        id="x"
        value=""
        onChange={vi.fn()}
        placeholder="All locations"
        allowEmpty
      />,
    );

    await waitFor(() => expect(screen.getByText('Main Bank')).toBeInTheDocument());
    const placeholder = screen.getByText('All locations') as HTMLOptionElement;
    expect(placeholder.disabled).toBe(false);
  });
});
