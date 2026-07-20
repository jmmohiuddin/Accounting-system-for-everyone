import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { AuditEventDto } from '@nfos/shared';
import { AuditTrailPage } from './audit-trail-page.js';

const { listAuditEventsMock, listFoundersMock } = vi.hoisted(() => ({
  listAuditEventsMock: vi.fn(),
  listFoundersMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    auditEventsApi: { listAuditEvents: listAuditEventsMock },
    foundersApi: { listFounders: listFoundersMock },
  };
});

function event(overrides: Partial<AuditEventDto> = {}): AuditEventDto {
  return {
    id: 'ae1',
    sequence: '1',
    eventType: 'tag.created',
    entityType: 'tag',
    entityId: 't1',
    founderId: null,
    payload: { tagId: 't1' },
    occurredAt: '2026-01-15T10:30:00.000Z',
    requestId: null,
    correlationId: null,
    prevHash: null,
    hash: 'c'.repeat(64),
    ...overrides,
  };
}

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <AuditTrailPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('AuditTrailPage', () => {
  it('renders the list of audit events', async () => {
    listFoundersMock.mockResolvedValue([]);
    listAuditEventsMock.mockResolvedValue({ items: [event()], nextCursor: null });
    renderPage();

    await waitFor(() => expect(screen.getByText('tag.created')).toBeInTheDocument());
  });

  it('shows an empty state when nothing matches', async () => {
    listFoundersMock.mockResolvedValue([]);
    listAuditEventsMock.mockResolvedValue({ items: [], nextCursor: null });
    renderPage();

    await waitFor(() => expect(screen.getByText('No audit events found')).toBeInTheDocument());
  });

  it('filtering by event type re-queries with the new filter and resets the cursor', async () => {
    listFoundersMock.mockResolvedValue([]);
    listAuditEventsMock.mockResolvedValue({ items: [event()], nextCursor: null });
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('tag.created')).toBeInTheDocument());
    await user.type(screen.getByLabelText('Filter by event type'), 'journal.posted');

    await waitFor(() =>
      expect(listAuditEventsMock).toHaveBeenLastCalledWith(
        expect.objectContaining({ eventType: 'journal.posted', cursor: undefined }),
      ),
    );
  });
});
