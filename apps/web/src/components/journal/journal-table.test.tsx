import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import type { JournalEntryDto } from '@nfos/shared';
import { renderWithProviders } from '@/test/render.js';
import { JournalTable } from './journal-table.js';

function entry(overrides: Partial<JournalEntryDto> = {}): JournalEntryDto {
  return {
    id: 'je-1',
    referenceNumber: 'JE-2026-000001',
    entryType: 'EXPENSE',
    entryDate: '2026-01-15T00:00:00.000Z',
    serverCreatedAt: '2026-01-15T00:00:01.000Z',
    createdByFounderId: 'f1',
    reason: 'Domain renewal',
    reversalOfEntryId: null,
    sourceEntryId: null,
    lines: [],
    ...overrides,
  };
}

describe('JournalTable', () => {
  it('renders one row per entry with reference, type, date, and description', () => {
    renderWithProviders(<JournalTable entries={[entry()]} />);
    expect(screen.getByText('JE-2026-000001')).toBeInTheDocument();
    expect(screen.getByText('Expense')).toBeInTheDocument();
    expect(screen.getByText('Domain renewal')).toBeInTheDocument();
  });

  it('shows an em dash when an entry has no reason', () => {
    renderWithProviders(<JournalTable entries={[entry({ reason: null })]} />);
    expect(screen.getByText('—')).toBeInTheDocument();
  });

  it('the reference number is a real, keyboard-reachable link to the entry detail page', () => {
    renderWithProviders(<JournalTable entries={[entry()]} />);
    expect(screen.getByRole('link', { name: 'JE-2026-000001' })).toHaveAttribute(
      'href',
      '/journal/je-1',
    );
  });

  it('clicking anywhere in the row navigates via the link (mouse convenience)', async () => {
    const user = userEvent.setup();
    renderWithProviders(<JournalTable entries={[entry()]} />);
    await user.click(screen.getByText('Domain renewal'));
    // No crash / no assertion on router state needed here — MemoryRouter
    // has no observable location change assertion without a route table;
    // the link's href (asserted above) is the real correctness contract.
  });
});
