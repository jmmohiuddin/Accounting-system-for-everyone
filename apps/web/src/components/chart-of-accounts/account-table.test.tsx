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
    // Semantic-role and statement-placement fields (AC-039, FR-14). None of
    // them is what this suite is about, so they default here and each test
    // overrides only what it exercises.
    systemRole: null,
    liquidityClass: null,
    incomeStatementClass: null,
    cashFlowClass: null,
    parentAccountId: null,
    isContra: false,
    contraOfAccountId: null,
    isSystem: false,
    normalBalance: 'DEBIT',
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

  // ── §6.4: read-only is not disabled ──────────────────────────────────

  it('with no handlers there is no Actions column at all — nothing dimmed', () => {
    // A Viewer sees the chart at full contrast with nothing to press. A
    // greyed-out row of buttons would tell them the screen is broken rather
    // than that it is not theirs to change.
    listFoundersMock.mockResolvedValue([]);
    renderWithProviders(<AccountTable accounts={[account()]} />);

    expect(screen.queryByRole('columnheader', { name: 'Actions' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('A-02: each row action names the account it acts on', async () => {
    listFoundersMock.mockResolvedValue([]);
    const onEdit = vi.fn();
    renderWithProviders(<AccountTable accounts={[account()]} onEdit={onEdit} />);

    const button = screen.getByRole('button', { name: 'Edit Tooling & Subscriptions' });
    // WCAG 2.5.3: the visible word starts the accessible name, so the two
    // cannot disagree for someone using speech input.
    expect(button).toHaveTextContent('Edit');
  });

  it('N-02: the code column is NOT right-aligned — it is an identifier, not a figure', () => {
    // The table primitive offers `numeric` and does not infer it, precisely
    // because a money column and a column of codes are indistinguishable to
    // a heuristic and want opposite treatment. This chart has no money
    // column at all: right-aligning the codes would rag the left edge the
    // eye scans down, which is the alignment N-02 exists to protect.
    listFoundersMock.mockResolvedValue([]);
    renderWithProviders(<AccountTable accounts={[account()]} />);

    const header = screen.getByRole('columnheader', { name: 'Code' });
    expect(header.className).not.toContain('text-right');
    expect(screen.getByRole('cell', { name: '6200' }).className).not.toContain('text-right');
  });

  it('T-08/A-06: the chart pins its header and names itself for a screen reader', () => {
    // A chart of accounts is the one table in the product that only ever
    // grows, so the header has to survive a scroll.
    listFoundersMock.mockResolvedValue([]);
    const { container } = renderWithProviders(<AccountTable accounts={[account()]} />);

    expect(container.querySelector('caption')).not.toBeNull();
    expect(screen.getByRole('table').className).toContain('[&_thead_th]:sticky');
  });

  it('names a semantic role in words rather than as the engine spells it', () => {
    listFoundersMock.mockResolvedValue([]);
    renderWithProviders(
      <AccountTable accounts={[account({ systemRole: 'OPENING_BALANCE_SUSPENSE' })]} />,
    );

    expect(screen.getByText(/Opening balance suspense/)).toBeInTheDocument();
    expect(screen.queryByText(/OPENING_BALANCE_SUSPENSE/)).not.toBeInTheDocument();
  });

  it('names a parent rather than printing the raw id it was given', () => {
    listFoundersMock.mockResolvedValue([]);
    const parent = account({ id: 'p1', code: '6000', name: 'Running Costs' });
    const child = account({ id: 'c1', code: '6200', parentAccountId: 'p1' });
    // The parent has been filtered out of the visible rows, which is exactly
    // when a lookup against the rendered rows alone would fail.
    renderWithProviders(<AccountTable accounts={[child]} directory={[parent, child]} />);

    expect(screen.getByText('Under 6000 Running Costs')).toBeInTheDocument();
  });
});
