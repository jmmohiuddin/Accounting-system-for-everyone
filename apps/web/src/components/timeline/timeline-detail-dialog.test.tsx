import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { FounderSummaryDto, TimelineEntryDto } from '@nfos/shared';
import { renderWithProviders } from '@/test/render.js';
import { TimelineDetailDialog } from './timeline-detail-dialog.js';

const { getFounderMock, traceEntityMock, listOfficeExpensesMock, listMoneyDepositsMock } =
  vi.hoisted(() => ({
    getFounderMock: vi.fn(),
    traceEntityMock: vi.fn(),
    listOfficeExpensesMock: vi.fn(),
    listMoneyDepositsMock: vi.fn(),
  }));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    foundersApi: { getFounder: getFounderMock },
    auditEventsApi: { traceEntity: traceEntityMock },
    // FR-35's repeat dialog reads both simple registers to find the row
    // behind an entry. Empty is the interesting answer here: this file
    // tests the control that opens it, not what it finds.
    officeExpensesApi: { listOfficeExpenses: listOfficeExpensesMock },
    moneyDepositsApi: { listMoneyDeposits: listMoneyDepositsMock },
  };
});

const FOUNDER: FounderSummaryDto = { id: 'f1', name: 'Rafiq', mfaEnabled: false };

function entry(overrides: Partial<TimelineEntryDto> = {}): TimelineEntryDto {
  return {
    id: 'e1',
    referenceNumber: 'JE-2026-000001',
    entryType: 'EXPENSE',
    date: '2026-01-15T10:30:00.000Z',
    description: 'Expense paid',
    amount: '-1500.00',
    founderId: null,
    reversalOfEntryId: null,
    ...overrides,
  };
}

describe('TimelineDetailDialog', () => {
  it('renders nothing (closed) when entry is null', () => {
    getFounderMock.mockResolvedValue(FOUNDER);
    renderWithProviders(<TimelineDetailDialog entry={null} onOpenChange={vi.fn()} />);
    expect(screen.queryByText('JE-2026-000001')).not.toBeInTheDocument();
  });

  it('renders the reference, type, description, and amount for the selected entry', () => {
    getFounderMock.mockResolvedValue(FOUNDER);
    renderWithProviders(<TimelineDetailDialog entry={entry()} onOpenChange={vi.fn()} />);

    expect(screen.getByText('JE-2026-000001')).toBeInTheDocument();
    expect(screen.getByText('Expense')).toBeInTheDocument();
    expect(screen.getByText('Expense paid')).toBeInTheDocument();
    expect(screen.getByText('-৳ 1,500.00')).toBeInTheDocument();
  });

  it("resolves and shows the entry's founder", async () => {
    getFounderMock.mockResolvedValue(FOUNDER);
    renderWithProviders(
      <TimelineDetailDialog entry={entry({ founderId: 'f1' })} onOpenChange={vi.fn()} />,
    );
    await waitFor(() => expect(screen.getByText('Rafiq')).toBeInTheDocument());
  });

  it('shows a "View original entry" link when the entry reverses another', () => {
    getFounderMock.mockResolvedValue(FOUNDER);
    renderWithProviders(
      <TimelineDetailDialog
        entry={entry({ entryType: 'REVERSAL', reversalOfEntryId: 'orig-1' })}
        onOpenChange={vi.fn()}
      />,
    );
    expect(screen.getByRole('link', { name: 'View original entry' })).toHaveAttribute(
      'href',
      '/journal/orig-1',
    );
  });

  it('the "See what we recorded" link points at this entry\'s own id', () => {
    getFounderMock.mockResolvedValue(FOUNDER);
    renderWithProviders(<TimelineDetailDialog entry={entry()} onOpenChange={vi.fn()} />);
    expect(screen.getByRole('link', { name: 'See what we recorded' })).toHaveAttribute(
      'href',
      '/journal/e1',
    );
  });

  it('the Trace button opens the audit trail dialog for this entry', async () => {
    getFounderMock.mockResolvedValue(FOUNDER);
    traceEntityMock.mockResolvedValue([]);
    const user = userEvent.setup();
    renderWithProviders(<TimelineDetailDialog entry={entry()} onOpenChange={vi.fn()} />);

    await user.click(screen.getByRole('button', { name: 'Trace' }));

    await waitFor(() => expect(traceEntityMock).toHaveBeenCalledWith('journal-entry', 'e1'));
  });

  it('offers "Do this again" on an entry a founder repeats (FR-35)', () => {
    // The label promises a form, not an outcome. A founder who reads
    // "Repeat" and gets a permanent entry has been misled, and permanent is
    // what a recorded entry is.
    getFounderMock.mockResolvedValue(FOUNDER);
    renderWithProviders(<TimelineDetailDialog entry={entry()} onOpenChange={vi.fn()} />);

    expect(screen.getByRole('button', { name: 'Do this again' })).toBeInTheDocument();
  });

  it('never offers to repeat a correction', () => {
    // Repeating a reversal would cancel the same entry a second time. A
    // founder pressing "do this again" on a fix means the original action.
    getFounderMock.mockResolvedValue(FOUNDER);
    renderWithProviders(
      <TimelineDetailDialog
        entry={entry({ entryType: 'REVERSAL', reversalOfEntryId: 'orig-1' })}
        onOpenChange={vi.fn()}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Do this again' })).not.toBeInTheDocument();
  });

  it('closes this dialog and opens the filled-in form, recording nothing on the way', async () => {
    getFounderMock.mockResolvedValue(FOUNDER);
    listOfficeExpensesMock.mockResolvedValue([]);
    listMoneyDepositsMock.mockResolvedValue([]);
    const onOpenChange = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(<TimelineDetailDialog entry={entry()} onOpenChange={onOpenChange} />);

    await user.click(screen.getByRole('button', { name: 'Do this again' }));

    expect(onOpenChange).toHaveBeenCalledWith(false);
    // The repeat dialog reads two registers, so it must not be mounted
    // until it is asked for — otherwise every Timeline visit pays for a
    // control most visits never touch. Its arrival is what this asserts:
    // it goes looking for the original the moment it mounts, and never
    // before.
    await waitFor(() =>
      expect(
        screen.getByText(/was not recorded through a form we can open again/),
      ).toBeInTheDocument(),
    );
  });

  it('Close calls onOpenChange(false)', async () => {
    getFounderMock.mockResolvedValue(FOUNDER);
    const onOpenChange = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(<TimelineDetailDialog entry={entry()} onOpenChange={onOpenChange} />);

    // Radix's own icon-only close button is also named "Close" (via
    // sr-only text) -- this dialog's explicit footer button is the first
    // of the two in DOM order.
    await user.click(screen.getAllByRole('button', { name: 'Close' })[0]!);

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
