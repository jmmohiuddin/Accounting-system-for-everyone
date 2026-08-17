import { screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { AccountSummaryDto } from '@nfos/shared';
import { renderWithProviders } from '@/test/render.js';
import { LearningProvider } from '@/components/learning';
import { AccountSelect } from './account-select.js';

const { listAccountsMock } = vi.hoisted(() => ({ listAccountsMock: vi.fn() }));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return { ...actual, accountsApi: { listAccounts: listAccountsMock } };
});

const OFFICE_EXPENSES: AccountSummaryDto = {
  id: 'a1',
  code: '6900',
  name: 'Office Expenses',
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

/**
 * The widest single Tier 1 leak in the product. This one picker feeds the
 * posting forms and a dozen register dialogs, so `Office Expenses (6900)` put
 * a raw GL code in front of an owner on every screen where they record
 * anything — §13.3 names this exact class of leak, and V-01 has no exception
 * for it.
 */
describe('AccountSelect', () => {
  it('shows the account name only in Simple mode — the code is absent from the DOM (V-01b)', async () => {
    listAccountsMock.mockResolvedValue([OFFICE_EXPENSES]);
    const { container } = renderWithProviders(
      <AccountSelect id="category" type="EXPENSE" value="" onChange={vi.fn()} />,
    );

    await waitFor(() => expect(screen.getByText('Office Expenses')).toBeInTheDocument());
    // Not dimmed, not `sr-only`, not `hidden`: gone. Hidden-but-present text
    // is still selected, copied, printed and read aloud.
    expect(container.textContent).not.toContain('6900');
  });

  it('shows the code in Accounting mode, where it is what an accountant looks for', async () => {
    listAccountsMock.mockResolvedValue([OFFICE_EXPENSES]);
    renderWithProviders(
      <LearningProvider mode="accounting">
        <AccountSelect id="category" type="EXPENSE" value="" onChange={vi.fn()} />
      </LearningProvider>,
    );

    await waitFor(() => expect(screen.getByText('Office Expenses (6900)')).toBeInTheDocument());
  });

  /**
   * M-02: mode is presentation and nothing else. The same option submits the
   * same account either way — a mode that could change what a form posts
   * would be a lie rather than a simplification.
   */
  it('submits the same value in both modes', async () => {
    listAccountsMock.mockResolvedValue([OFFICE_EXPENSES]);

    const simple = renderWithProviders(
      <AccountSelect id="category" type="EXPENSE" value="" onChange={vi.fn()} />,
    );
    await waitFor(() => expect(screen.getByText('Office Expenses')).toBeInTheDocument());
    const simpleValue = (
      simple.container.querySelector('option[value="6900"]') as HTMLOptionElement | null
    )?.value;
    simple.unmount();

    const accounting = renderWithProviders(
      <LearningProvider mode="accounting">
        <AccountSelect id="category" type="EXPENSE" value="" onChange={vi.fn()} />
      </LearningProvider>,
    );
    await waitFor(() => expect(screen.getByText('Office Expenses (6900)')).toBeInTheDocument());
    const accountingValue = (
      accounting.container.querySelector('option[value="6900"]') as HTMLOptionElement | null
    )?.value;

    expect(simpleValue).toBe('6900');
    expect(accountingValue).toBe('6900');
  });

  /** A-11: the field's error has to reach the control that was rejected. */
  it('forwards the association attributes a FormField sets on it', async () => {
    listAccountsMock.mockResolvedValue([OFFICE_EXPENSES]);
    renderWithProviders(
      <AccountSelect
        id="category"
        type="EXPENSE"
        value=""
        onChange={vi.fn()}
        aria-describedby="category-error"
        aria-invalid
      />,
    );

    await waitFor(() => expect(screen.getByText('Office Expenses')).toBeInTheDocument());
    const select = document.getElementById('category')!;
    expect(select).toHaveAttribute('aria-describedby', 'category-error');
    expect(select).toHaveAttribute('aria-invalid', 'true');
  });
});
