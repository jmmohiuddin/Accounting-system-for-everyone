import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { AuditEventDto } from '@nfos/shared';
import { describeTier1Violations, findTier1Violations } from '@/mode';
import { renderWithProviders } from '@/test/render.js';
import { TraceDialog } from './trace-dialog.js';
import { EVENT_LABELS, UNLABELLED_EVENT } from './event-labels.js';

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
    // Simple mode is `renderWithProviders`'s default, and the product's.
    await waitFor(() => expect(screen.getByText('Recorded')).toBeInTheDocument());
    expect(screen.getByText('Undone by a correction')).toBeInTheDocument();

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

  /**
   * The defect this dialog carried: `EVENT_LABELS[type] ?? type`, mapping
   * fourteen of the backend's sixty-one event types. The rest rendered
   * their internal key — and this dialog is reachable in Simple mode
   * (Timeline → an entry → Trace), where `journal.posted` is two banned
   * words in one string.
   */
  describe('what it calls each recorded action (V-01)', () => {
    function everyEventType() {
      return Object.keys(EVENT_LABELS).map((eventType, index) =>
        event({ id: `ae${index}`, sequence: String(index), eventType }),
      );
    }

    /**
     * The rendered dialog, once every event has arrived.
     *
     * Returns the portal ROOT rather than `render`'s container, and waits
     * on the row count rather than on any label — both so that a failure
     * is the leak these tests are about, and not an empty tree or a
     * missing element standing in for one.
     */
    async function openDialog(): Promise<HTMLElement> {
      const dialog = await screen.findByRole('dialog');
      await waitFor(() =>
        expect(within(dialog).getAllByRole('listitem')).toHaveLength(
          Object.keys(EVENT_LABELS).length,
        ),
      );
      return dialog;
    }

    it('renders no internal identifier for ANY event type the backend can emit', async () => {
      // Every type, through the real component, in the mode the product
      // defaults to. A spot-check of one or two would have passed before
      // the fix as readily as after it.
      traceEntityMock.mockResolvedValue(everyEventType());
      renderWithProviders(
        <TraceDialog entityType="journal-entry" entityId="je1" onOpenChange={vi.fn()} />,
      );

      // Waits on the dialog TITLE, not on a label: a wait keyed to one of
      // the strings under test would time out before the assertion below
      // ever ran, and report a missing element instead of the leak.
      const dialog = await openDialog();
      // NOT `render`'s `container`. A Radix dialog renders through a
      // PORTAL into document.body, so the returned container is empty and
      // every assertion made against it passes without reading anything.
      expect(dialog.textContent).not.toMatch(/[a-z][a-zA-Z-]*\.[a-z][a-zA-Z]/);
      expect(dialog.textContent).not.toContain(UNLABELLED_EVENT);
    });

    it('carries no Tier 1 term anywhere in the rendered dialog', async () => {
      traceEntityMock.mockResolvedValue(everyEventType());
      renderWithProviders(
        <TraceDialog entityType="journal-entry" entityId="je1" onOpenChange={vi.fn()} />,
      );

      const dialog = await openDialog();
      // V-01b wants ABSENCE from the DOM, which is the only thing this
      // assertion accepts — a dimmed or sr-only label is still selectable,
      // still copied, still printed and still read aloud.
      const violations = findTier1Violations(dialog);
      expect(violations, describeTier1Violations(violations)).toEqual([]);
    });

    it('says it in bookkeeping words once the reader has asked for them', async () => {
      traceEntityMock.mockResolvedValue([event({ eventType: 'journal.posted' })]);
      renderWithProviders(
        <TraceDialog entityType="journal-entry" entityId="je1" onOpenChange={vi.fn()} />,
        { mode: 'ACCOUNTING' },
      );

      // V-01 governs Simple mode only. Paraphrasing for a bookkeeper too
      // would cost them the word they actually use.
      await waitFor(() => expect(screen.getByText('Entry posted')).toBeInTheDocument());
      expect(screen.getByText('Chain position')).toBeInTheDocument();
    });

    it('names the chain in words a reader who has not met one can follow', async () => {
      traceEntityMock.mockResolvedValue([event({ prevHash: null })]);
      renderWithProviders(
        <TraceDialog entityType="journal-entry" entityId="je1" onOpenChange={vi.fn()} />,
      );

      // M-03: the chain data itself is shown in BOTH modes — "this record
      // is sealed, and here is the seal" is a claim the owner is entitled
      // to check. Only what it is CALLED changes.
      await waitFor(() =>
        expect(screen.getByText('Number in the sealed history')).toBeInTheDocument(),
      );
      expect(screen.getByText('Its seal')).toBeInTheDocument();
      expect(screen.getByText('(the very first record)')).toBeInTheDocument();
    });
  });

  it('Close calls onOpenChange(false)', async () => {
    traceEntityMock.mockResolvedValue([event()]);
    const onOpenChange = vi.fn();
    const user = userEvent.setup();
    renderWithProviders(
      <TraceDialog entityType="journal-entry" entityId="je1" onOpenChange={onOpenChange} />,
    );

    await waitFor(() => expect(screen.getByText('Recorded')).toBeInTheDocument());
    await user.click(screen.getAllByRole('button', { name: 'Close' })[0]!);

    expect(onOpenChange).toHaveBeenCalledWith(false);
  });
});
