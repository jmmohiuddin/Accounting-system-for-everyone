import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { AuditEventDto } from '@nfos/shared';
import { renderWithProviders } from '@/test/render.js';
import { TraceDialog } from './trace-dialog.js';

const { traceEntityMock } = vi.hoisted(() => ({ traceEntityMock: vi.fn() }));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return { ...actual, auditEventsApi: { traceEntity: traceEntityMock } };
});

function event(overrides: Partial<AuditEventDto> = {}): AuditEventDto {
  return {
    id: 'ae1',
    sequence: '5',
    eventType: 'journal.posted',
    entityType: 'journal-entry',
    entityId: 'je1',
    founderId: 'f1',
    payload: { entryId: 'je1' },
    occurredAt: '2026-01-15T10:30:00.000Z',
    requestId: 'r1',
    correlationId: 'c1',
    prevHash: 'a'.repeat(64),
    hash: 'b'.repeat(64),
    ...overrides,
  };
}

describe('TraceDialog', () => {
  it('renders nothing (closed) when entityId is null', () => {
    traceEntityMock.mockResolvedValue([]);
    renderWithProviders(
      <TraceDialog entityType="journal-entry" entityId={null} onOpenChange={vi.fn()} />,
    );
    expect(screen.queryByText('Audit trail')).not.toBeInTheDocument();
  });

  it('fetches and renders the trace for the given entity, in chronological order', async () => {
    traceEntityMock.mockResolvedValue([
      event({ id: 'ae2', sequence: '6', eventType: 'journal.reversed' }),
      event({ id: 'ae1', sequence: '5', eventType: 'journal.posted' }),
    ]);
    renderWithProviders(
      <TraceDialog entityType="journal-entry" entityId="je1" onOpenChange={vi.fn()} />,
    );

    await waitFor(() => expect(traceEntityMock).toHaveBeenCalledWith('journal-entry', 'je1'));
    await waitFor(() => expect(screen.getByText('Posted')).toBeInTheDocument());
    expect(screen.getByText('Reversed')).toBeInTheDocument();

    const items = screen.getAllByText(/^#\d/, { selector: 'dd' });
    expect(items.map((el) => el.textContent)).toEqual(['#5', '#6']);
  });

  it('shows an empty state when no events are recorded for this entity', async () => {
    traceEntityMock.mockResolvedValue([]);
    renderWithProviders(
      <TraceDialog entityType="journal-entry" entityId="je1" onOpenChange={vi.fn()} />,
    );
    await waitFor(() => expect(screen.getByText('No audit events found')).toBeInTheDocument());
  });

  it('Close calls onOpenChange(false)', async () => {
    traceEntityMock.mockResolvedValue([event()]);
    const onOpenChange = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(
      <TraceDialog entityType="journal-entry" entityId="je1" onOpenChange={onOpenChange} />,
    );

    await waitFor(() => expect(screen.getByText('Posted')).toBeInTheDocument());
    await user.click(screen.getAllByRole('button', { name: 'Close' })[0]!);

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
