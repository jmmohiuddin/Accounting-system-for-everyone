import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AccountSummaryDto, FounderSummaryDto } from '@nfos/shared';
import { renderWithProviders } from '@/test/render.js';
import { AccountTable } from './account-table.js';

const { listFoundersMock } = vi.hoisted(() => ({ listFoundersMock: vi.fn() }));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return { ...actual, foundersApi: { listFounders: listFoundersMock } };
});

const FOUNDERS: FounderSummaryDto[] = [{ id: 'f1', name: 'Rafiq', mfaEnabled: false }];

function account(overrides: Partial<AccountSummaryDto> = {}): AccountSummaryDto {
  return {
    id: 'a1',
    code: '6200',
    name: 'Tooling & Subscriptions',
    type: 'EXPENSE',
    equitySubtype: null,
    founderId: null,
    archivedAt: null,
    ...overrides,
  };
}

describe('AccountTable', () => {
  it('renders one row per account with code, name, type, and status', async () => {
    listFoundersMock.mockResolvedValue([]);
    renderWithProviders(<AccountTable accounts={[account()]} />);

    expect(screen.getByText('6200')).toBeInTheDocument();
    expect(screen.getByText('Tooling & Subscriptions')).toBeInTheDocument();
    expect(screen.getByText('Expense')).toBeInTheDocument();
    expect(screen.getByText('Active')).toBeInTheDocument();
  });

  it('shows the Archived status badge for an archived account', () => {
    listFoundersMock.mockResolvedValue([]);
    renderWithProviders(
      <AccountTable accounts={[account({ archivedAt: '2026-01-01T00:00:00.000Z' })]} />,
    );
    expect(screen.getByText('Archived')).toBeInTheDocument();
  });

  it('shows the equity subtype label next to the type badge when present', () => {
    listFoundersMock.mockResolvedValue([]);
    renderWithProviders(
      <AccountTable
        accounts={[
          account({
            code: '3100',
            name: "Rafiq's Capital",
            type: 'EQUITY',
            equitySubtype: 'CAPITAL',
            founderId: 'f1',
          }),
        ]}
      />,
    );
    expect(screen.getByText('Capital')).toBeInTheDocument();
  });

  it("resolves a per-founder account's founderId to the founder's name", async () => {
    listFoundersMock.mockResolvedValue(FOUNDERS);
    renderWithProviders(
      <AccountTable accounts={[account({ code: '3100', type: 'EQUITY', founderId: 'f1' })]} />,
    );
    await waitFor(() => expect(screen.getByText('Rafiq')).toBeInTheDocument());
  });

  it('shows an em dash for accounts with no founder', () => {
    listFoundersMock.mockResolvedValue([]);
    renderWithProviders(<AccountTable accounts={[account()]} />);
    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('the account code is a real link to its detail page', () => {
    listFoundersMock.mockResolvedValue([]);
    renderWithProviders(<AccountTable accounts={[account()]} />);
    expect(screen.getByRole('link', { name: '6200' })).toHaveAttribute(
      'href',
      '/chart-of-accounts/6200',
    );
  });
});
