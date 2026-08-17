import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { ReconciliationReportDto, ReconciliationWorkspaceDto } from '@nfos/shared';
import { ModeProvider, type Mode } from '@/mode';
import { describeTier1Violations, findTier1Violations } from '@/mode/tier1-terms.js';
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

/** Bank matching is in the Simple-mode navigation, so this report is one a
 * Simple-mode reader genuinely reaches — hence the mode is a parameter and
 * not an assumption. */
function renderPage(mode: Mode = 'ACCOUNTING') {
  useThemeMock.mockReturnValue({ resolvedTheme: 'light', setTheme: vi.fn() });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <ModeProvider initialMode={mode}>
        <MemoryRouter initialEntries={['/reconciliation/import-1/report']}>
          <Routes>
            <Route path="/reconciliation/:id/report" element={<ReconciliationReportPage />} />
          </Routes>
        </MemoryRouter>
      </ModeProvider>
    </QueryClientProvider>,
  );
}

describe('ReconciliationReportPage', () => {
  it('renders the report figures once loaded', async () => {
    getWorkspaceMock.mockResolvedValue(workspace());
    getReportMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() => expect(screen.getAllByText('৳ 500.00').length).toBeGreaterThan(0));
    expect(screen.getAllByText('৳ 0.00').length).toBeGreaterThan(0); // opening/outstanding/difference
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

describe('ReconciliationReportPage — print and statement rules', () => {
  /**
   * P-02, and the reason it is worth a test: the `<h1>` and the period both
   * sat inside the same `print:hidden` wrapper as the buttons, so a printed
   * copy of this report carried a logo and nothing else identifying it —
   * not its name, not its period, not its basis. A printed page nobody can
   * identify is worse than no printed page.
   */
  it('P-02: the title and the period survive printing — only the buttons are print-hidden', async () => {
    getWorkspaceMock.mockResolvedValue(workspace());
    getReportMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() =>
      expect(screen.getByRole('heading', { name: 'Reconciliation Report' })).toBeInTheDocument(),
    );

    const heading = screen.getByRole('heading', { name: 'Reconciliation Report' });
    expect(heading.closest('.print\\:hidden')).toBeNull();

    const period = screen.getByText(/For the period 1 July 2026 to 31 July 2026/);
    expect(period.closest('.print\\:hidden')).toBeNull();

    // The buttons themselves still are.
    expect(screen.getByRole('button', { name: 'Print' }).closest('.print\\:hidden')).not.toBeNull();
  });

  it('§7.3: the period reads as dates, not as the raw ISO strings the DTO carries', async () => {
    getWorkspaceMock.mockResolvedValue(workspace());
    getReportMock.mockResolvedValue(report());
    const { container } = renderPage();

    await waitFor(() => expect(screen.getAllByText('৳ 500.00').length).toBeGreaterThan(0));
    expect(container.textContent).not.toContain('2026-07-01');
    expect(container.textContent).not.toContain('2026-07-31');
  });

  it('INV-18 / P-03: states its basis, and its footer states when it was generated', async () => {
    getWorkspaceMock.mockResolvedValue(workspace());
    getReportMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() => expect(screen.getAllByText('৳ 500.00').length).toBeGreaterThan(0));
    expect(screen.getByText(/· Accrual basis/)).toBeInTheDocument();
    // The backend's own record of when it produced the report, not a clock
    // reading taken when the page happened to render.
    expect(screen.getByText('Generated 1 August 2026 at 00:00 UTC.')).toBeInTheDocument();
  });

  it('T-01 / N-02: the figures are right-aligned money cells, not a left-aligned list', async () => {
    getWorkspaceMock.mockResolvedValue(workspace());
    getReportMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() => expect(screen.getAllByText('৳ 500.00').length).toBeGreaterThan(0));
    const cell = screen.getAllByText('৳ 500.00')[0]!.closest('td');
    expect(cell?.className).toContain('text-right');
    expect(cell?.className).toContain('tabular-nums');
  });

  it('T-04: the Difference is ruled as the final figure of the report', async () => {
    getWorkspaceMock.mockResolvedValue(workspace());
    getReportMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() => expect(screen.getByText('Difference')).toBeInTheDocument());
    expect(screen.getByText('Difference').closest('tr')?.className).toContain(
      'statement-row-total',
    );
  });

  it('V-01: no Tier 1 term reaches a Simple-mode reader, who can get here from Bank matching', async () => {
    getWorkspaceMock.mockResolvedValue(workspace());
    getReportMock.mockResolvedValue(report());
    const { container } = renderPage('SIMPLE');

    await waitFor(() => expect(screen.getAllByText('৳ 500.00').length).toBeGreaterThan(0));
    const violations = findTier1Violations(container);
    expect(violations, describeTier1Violations(violations)).toEqual([]);
  });
});
