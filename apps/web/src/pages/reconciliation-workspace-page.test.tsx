import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { ReconciliationMatchDto, ReconciliationWorkspaceDto } from '@nfos/shared';
import { ReconciliationWorkspacePage } from './reconciliation-workspace-page.js';

const { getWorkspaceMock, confirmAmbiguousMatchMock, completeReconciliationMock } = vi.hoisted(
  () => ({
    getWorkspaceMock: vi.fn(),
    confirmAmbiguousMatchMock: vi.fn(),
    completeReconciliationMock: vi.fn(),
  }),
);
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    reconciliationApi: {
      getWorkspace: getWorkspaceMock,
      confirmAmbiguousMatch: confirmAmbiguousMatchMock,
      resolveDuplicate: vi.fn(),
      investigateAnomaly: vi.fn(),
      acceptCorrection: vi.fn(),
      classifyUnknown: vi.fn(),
      completeReconciliation: completeReconciliationMock,
    },
  };
});

function match(overrides: Partial<ReconciliationMatchDto> = {}): ReconciliationMatchDto {
  return {
    id: 'match-1',
    moneyAccountId: 'ma1',
    statementLineId: 'sline-1',
    journalLineId: 'jline-1',
    matchType: 'MATCHED',
    resolution: 'CONFIRMED',
    resultingJournalEntryId: null,
    notes: null,
    resolvedByFounderId: null,
    resolvedAt: null,
    createdAt: '2026-07-01T00:00:00.000Z',
    ...overrides,
  };
}

function workspace(matches: ReconciliationMatchDto[]): ReconciliationWorkspaceDto {
  return {
    statementImport: {
      id: 'import-1',
      moneyAccountId: 'ma1',
      periodStart: '2026-07-01T00:00:00.000Z',
      periodEnd: '2026-07-31T00:00:00.000Z',
      openingBalance: '0.00',
      closingBalance: '500.00',
      fileName: 'july.csv',
      status: 'IN_PROGRESS',
      completedAt: null,
      importedByFounderId: 'f1',
      createdAt: '2026-07-01T00:00:00.000Z',
    },
    statementLines: [
      {
        id: 'sline-1',
        statementImportId: 'import-1',
        date: '2026-07-05T00:00:00.000Z',
        amount: '500.00',
        description: 'Client payment',
        externalReference: null,
      },
    ],
    matches,
  };
}

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/reconciliation/import-1']}>
        <Routes>
          <Route path="/reconciliation/:id" element={<ReconciliationWorkspacePage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('ReconciliationWorkspacePage', () => {
  it('a fully resolved workspace enables Complete Reconciliation', async () => {
    getWorkspaceMock.mockResolvedValue(workspace([match()]));
    renderPage();

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Complete reconciliation' })).toBeEnabled(),
    );
  });

  it('disables Complete Reconciliation and shows the count while items are still pending', async () => {
    getWorkspaceMock.mockResolvedValue(
      workspace([
        match(),
        match({
          id: 'match-2',
          statementLineId: 'sline-2',
          matchType: 'UNKNOWN',
          resolution: 'PENDING',
          journalLineId: null,
        }),
      ]),
    );
    renderPage();

    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Complete reconciliation (1 left)' }),
      ).toBeDisabled(),
    );
  });

  it('confirming an AMBIGUOUS candidate calls the API with that candidate id', async () => {
    getWorkspaceMock.mockResolvedValue(
      workspace([
        match({ matchType: 'AMBIGUOUS', resolution: 'PENDING', journalLineId: 'jline-1' }),
        match({
          id: 'match-1b',
          matchType: 'AMBIGUOUS',
          resolution: 'PENDING',
          journalLineId: 'jline-2',
        }),
      ]),
    );
    confirmAmbiguousMatchMock.mockResolvedValue(match({ resolution: 'CONFIRMED' }));
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Ambiguous match')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Confirm option 1' }));

    await waitFor(() => expect(confirmAmbiguousMatchMock).toHaveBeenCalledWith('match-1'));
  });

  it('clicking Complete Reconciliation calls the API for this statement import', async () => {
    getWorkspaceMock.mockResolvedValue(workspace([match()]));
    completeReconciliationMock.mockResolvedValue({
      id: 'report-1',
      statementImportId: 'import-1',
      openingBalance: '0.00',
      closingBalance: '500.00',
      confirmedTotal: '500.00',
      outstandingTotal: '0.00',
      adjustedBookBalance: '500.00',
      difference: '0.00',
      unknownCount: 0,
      duplicateCount: 0,
      anomalyCount: 0,
      correctionCount: 0,
      generatedByFounderId: 'f1',
      createdAt: '2026-08-01T00:00:00.000Z',
    });
    const user = userEvent.setup();
    renderPage();

    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Complete reconciliation' })).toBeEnabled(),
    );
    await user.click(screen.getByRole('button', { name: 'Complete reconciliation' }));

    await waitFor(() => expect(completeReconciliationMock).toHaveBeenCalledWith('import-1'));
  });
});
