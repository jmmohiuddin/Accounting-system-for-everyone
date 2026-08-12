import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { ReconciliationReportDto, ReconciliationWorkspaceDto } from '@nfos/shared';
import { ReconciliationReportPage } from './reconciliation-report-page.js';

const { getWorkspaceMock, getReportMock, reopenReconciliationMock } = vi.hoisted(() => ({
  getWorkspaceMock: vi.fn(),
  getReportMock: vi.fn(),
  reopenReconciliationMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    reconciliationApi: {
      getWorkspace: getWorkspaceMock,
      getReport: getReportMock,
      reopenReconciliation: reopenReconciliationMock,
    },
  };
});

const { useThemeMock } = vi.hoisted(() => ({ useThemeMock: vi.fn() }));
vi.mock('@/providers', async () => {
  const actual = await vi.importActual<typeof import('@/providers')>('@/providers');
  return { ...actual, useTheme: useThemeMock };
});

function report(overrides: Partial<ReconciliationReportDto> = {}): ReconciliationReportDto {
  return {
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
    ...overrides,
  };
}

function workspace(): ReconciliationWorkspaceDto {
  return {
    statementImport: {
      id: 'import-1',
      moneyAccountId: 'ma1',
      periodStart: '2026-07-01T00:00:00.000Z',
      periodEnd: '2026-07-31T00:00:00.000Z',
      openingBalance: '0.00',
      closingBalance: '500.00',
      fileName: 'july.csv',
      status: 'COMPLETED',
      completedAt: '2026-08-01T00:00:00.000Z',
      importedByFounderId: 'f1',
      createdAt: '2026-07-01T00:00:00.000Z',
    },
    statementLines: [],
    matches: [],
  };
}

function renderPage() {
  useThemeMock.mockReturnValue({ resolvedTheme: 'light', setTheme: vi.fn() });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/reconciliation/import-1/report']}>
        <Routes>
          <Route path="/reconciliation/:id/report" element={<ReconciliationReportPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('ReconciliationReportPage', () => {
  it('renders the report figures once loaded', async () => {
    getWorkspaceMock.mockResolvedValue(workspace());
    getReportMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() => expect(screen.getAllByText('৳500.00').length).toBeGreaterThan(0));
    expect(screen.getAllByText('৳0.00').length).toBeGreaterThan(0); // opening/outstanding/difference
  });

  it('shows an empty state when reconciliation was never completed', async () => {
    getWorkspaceMock.mockResolvedValue(workspace());
    getReportMock.mockResolvedValue(null);
    renderPage();

    await waitFor(() => expect(screen.getByText('No report yet')).toBeInTheDocument());
  });

  it('Reopen calls the API for this statement import', async () => {
    getWorkspaceMock.mockResolvedValue(workspace());
    getReportMock.mockResolvedValue(report());
    reopenReconciliationMock.mockResolvedValue({ id: 'import-1', status: 'IN_PROGRESS' });
    const user = userEvent.setup();
    renderPage();

    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Reopen reconciliation/ })).toBeInTheDocument(),
    );
    await user.click(screen.getByRole('button', { name: /Reopen reconciliation/ }));

    await waitFor(() => expect(reopenReconciliationMock).toHaveBeenCalledWith('import-1'));
  });
});
