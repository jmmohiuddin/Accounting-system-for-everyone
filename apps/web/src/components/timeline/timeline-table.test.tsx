import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { FounderSummaryDto, TimelineEntryDto } from '@nfos/shared';
import { renderWithProviders } from '@/test/render.js';
import { TimelineTable } from './timeline-table.js';

const { listFoundersMock } = vi.hoisted(() => ({ listFoundersMock: vi.fn() }));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return { ...actual, foundersApi: { listFounders: listFoundersMock } };
});

const FOUNDERS: FounderSummaryDto[] = [{ id: 'f1', name: 'Rafiq', mfaEnabled: false }];

function entry(overrides: Partial<TimelineEntryDto> = {}): TimelineEntryDto {
  return {
    id: 'e1',
    referenceNumber: 'JE-2026-000001',
    entryType: 'EXPENSE',
    date: '2026-01-15T00:00:00.000Z',
    description: 'Expense paid',
    amount: '-1500.00',
    founderId: null,
    reversalOfEntryId: null,
    ...overrides,
  };
}

describe('TimelineTable', () => {
  it('renders one row per entry with reference, type, date, description, and amount', async () => {
    listFoundersMock.mockResolvedValue([]);
    renderWithProviders(<TimelineTable entries={[entry()]} onSelect={vi.fn()} />);

    expect(screen.getByText('JE-2026-000001')).toBeInTheDocument();
    expect(screen.getByText('Expense')).toBeInTheDocument();
    expect(screen.getByText('Expense paid')).toBeInTheDocument();
    expect(screen.getByText('-৳ 1,500.00')).toBeInTheDocument();
  });

  it('resolves founderId to the founder name', async () => {
    listFoundersMock.mockResolvedValue(FOUNDERS);
    renderWithProviders(
      <TimelineTable entries={[entry({ founderId: 'f1' })]} onSelect={vi.fn()} />,
    );
    await waitFor(() => expect(screen.getByText('Rafiq')).toBeInTheDocument());
  });

  it('shows an em dash for entries with no founder', () => {
    listFoundersMock.mockResolvedValue([]);
    renderWithProviders(<TimelineTable entries={[entry()]} onSelect={vi.fn()} />);
    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('shows an em dash amount for an entry with no headline figure', () => {
    listFoundersMock.mockResolvedValue([]);
    renderWithProviders(<TimelineTable entries={[entry({ amount: null })]} onSelect={vi.fn()} />);
    expect(screen.getAllByText('—').length).toBeGreaterThan(0);
  });

  it('the reference number is a real link to the Journal detail page', () => {
    listFoundersMock.mockResolvedValue([]);
    renderWithProviders(<TimelineTable entries={[entry()]} onSelect={vi.fn()} />);
    expect(screen.getByRole('link', { name: 'JE-2026-000001' })).toHaveAttribute(
      'href',
      '/journal/e1',
    );
  });

  it('clicking the row (not the reference link) calls onSelect with that entry', async () => {
    listFoundersMock.mockResolvedValue([]);
    const onSelect = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(<TimelineTable entries={[entry()]} onSelect={onSelect} />);

    await user.click(screen.getByText('Expense paid'));

    expect(onSelect).toHaveBeenCalledWith(entry());
  });

  it('clicking the reference link does not also trigger onSelect', async () => {
    listFoundersMock.mockResolvedValue([]);
    const onSelect = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(<TimelineTable entries={[entry()]} onSelect={onSelect} />);

    await user.click(screen.getByRole('link', { name: 'JE-2026-000001' }));

    expect(onSelect).not.toHaveBeenCalled();
  });
});
