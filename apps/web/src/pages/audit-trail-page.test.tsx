import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuditEventDto } from '@nfos/shared';
import { ModeProvider, describeTier1Violations, findTier1Violations, type Mode } from '@/mode';
import { installLocalStorageStub } from '@/mode/test-local-storage.js';
import { AuditTrailPage } from './audit-trail-page.js';

installLocalStorageStub();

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

function renderPage(mode: Mode = 'ACCOUNTING') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <ModeProvider initialMode={mode}>
          <AuditTrailPage />
        </ModeProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

// A call COUNT is load-bearing below ("does not fetch a log it is not
// going to show"), and a spy carrying another test's calls would make that
// assertion fail for a reason that has nothing to do with it.
beforeEach(() => {
  vi.clearAllMocks();
});

describe('AuditTrailPage', () => {
  it('renders the list of audit events', async () => {
    listFoundersMock.mockResolvedValue([]);
    listAuditEventsMock.mockResolvedValue({ items: [event()], nextCursor: null });
    renderPage();

    await waitFor(() => expect(screen.getByText('tag.created')).toBeInTheDocument());
  });

  /**
   * The identifier alone was the whole cell, so reading the log at all
   * required already knowing the vocabulary. Both are shown now — the name
   * to read it by, and the identifier because the filter above the table
   * is typed in exactly those strings.
   */
  it('names each event as well as showing the identifier the filter takes', async () => {
    listFoundersMock.mockResolvedValue([]);
    listAuditEventsMock.mockResolvedValue({
      items: [event({ eventType: 'close.periodLocked' })],
      nextCursor: null,
    });
    renderPage();

    await waitFor(() => expect(screen.getByText('Period locked')).toBeInTheDocument());
    expect(screen.getByText('close.periodLocked')).toBeInTheDocument();
  });

  /**
   * T-08 and A-06. The log grows without bound and half its columns are
   * indistinguishable hex, so a reader who has scrolled past the header has
   * no way to tell which column they are in — and "#" as a heading tells a
   * screen-reader user nothing whatsoever.
   */
  it('describes its own structure, and names the column headed "#"', async () => {
    listFoundersMock.mockResolvedValue([]);
    listAuditEventsMock.mockResolvedValue({ items: [event()], nextCursor: null });
    renderPage();

    await waitFor(() => expect(screen.getByText('tag.created')).toBeInTheDocument());
    expect(screen.getByRole('table')).toHaveAccessibleDescription(
      /each seal is computed from the one before it/i,
    );
    expect(screen.getByText('Every recorded action, newest first')).toBeInTheDocument();
    expect(screen.getByText('Position in the chain')).toBeInTheDocument();
  });

  it('shows an empty state when nothing matches', async () => {
    listFoundersMock.mockResolvedValue([]);
    listAuditEventsMock.mockResolvedValue({ items: [], nextCursor: null });
    renderPage();

    await waitFor(() => expect(screen.getByText('No audit events found')).toBeInTheDocument());
  });

  /**
   * V-01 / V-01b. `mode/navigation.ts` already leaves this route unlisted
   * in Simple mode and says why — the filter is typed in backend event
   * names, "Tier 1 vocabulary in the one place a user must type". But an
   * unlisted link hides the LINK; the route stayed reachable by URL, back
   * button or bookmark, and served a table of `journal.posted` and
   * 64-character hashes to a reader the vocabulary rule exists to protect.
   */
  describe('in Simple mode', () => {
    it('refuses in place rather than rendering the raw log', async () => {
      listFoundersMock.mockResolvedValue([]);
      listAuditEventsMock.mockResolvedValue({ items: [event()], nextCursor: null });
      renderPage('SIMPLE');

      expect(await screen.findByText('This one is written for bookkeepers')).toBeInTheDocument();
      expect(screen.queryByText('tag.created')).toBeNull();
      expect(screen.queryByRole('table')).toBeNull();
    });

    it('does not fetch a log it is not going to show', async () => {
      listFoundersMock.mockResolvedValue([]);
      listAuditEventsMock.mockResolvedValue({ items: [event()], nextCursor: null });
      renderPage('SIMPLE');

      await screen.findByText('This one is written for bookkeepers');
      // The refusal is a component boundary, not a branch around a
      // rendered tree — so the query never fires at all, rather than
      // fetching every chained event in the system for a reader who will
      // not be shown one.
      expect(listAuditEventsMock).not.toHaveBeenCalled();
    });

    it('the refusal itself carries no Tier 1 term', async () => {
      listFoundersMock.mockResolvedValue([]);
      listAuditEventsMock.mockResolvedValue({ items: [], nextCursor: null });
      const { container } = renderPage('SIMPLE');

      await screen.findByText('This one is written for bookkeepers');
      // The copy has to say what the screen DOES without naming any of it:
      // naming it would leak the exact vocabulary the refusal exists to
      // keep off the screen.
      const violations = findTier1Violations(container);
      expect(violations, describeTier1Violations(violations)).toEqual([]);
    });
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
