import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { FounderEquityStatementDto } from '@nfos/shared';
import { FounderEquityReportPage } from './founder-equity-report-page.js';

const { getFounderEquityStatementMock } = vi.hoisted(() => ({
  getFounderEquityStatementMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return { ...actual, reportsApi: { getFounderEquityStatement: getFounderEquityStatementMock } };
});

const { downloadCsvMock } = vi.hoisted(() => ({ downloadCsvMock: vi.fn() }));
vi.mock('@/lib/csv-export.js', () => ({ downloadCsv: downloadCsvMock }));

const { useThemeMock } = vi.hoisted(() => ({ useThemeMock: vi.fn() }));
vi.mock('@/providers', async () => {
  const actual = await vi.importActual<typeof import('@/providers')>('@/providers');
  return { ...actual, useTheme: useThemeMock };
});

function statement(overrides: Partial<FounderEquityStatementDto> = {}): FounderEquityStatementDto {
  return {
    founderId: 'f1',
    founderName: 'Abul Bashar Maruf',
    capitalEntries: [
      {
        date: '2026-01-01T00:00:00.000Z',
        referenceNumber: 'JE-2026-000001',
        entryType: 'CAPITAL_CONTRIBUTION',
        amount: '1000.00',
        runningBalance: '1000.00',
      },
    ],
    profitShareEntries: [],
    closingCapital: '1000.00',
    closingProfitShare: '0.00',
    ...overrides,
  };
}

function renderPage(founderId = 'f1') {
  useThemeMock.mockReturnValue({ resolvedTheme: 'light', setTheme: vi.fn() });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[`/reports/founder-equity/${founderId}`]}>
        <Routes>
          <Route path="/reports/founder-equity/:founderId" element={<FounderEquityReportPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('FounderEquityReportPage', () => {
  it("renders the founder's name, capital entries, and closing balances", async () => {
    getFounderEquityStatementMock.mockResolvedValue(statement());
    renderPage();

    await waitFor(() =>
      expect(screen.getByText('Abul Bashar Maruf — Equity Statement')).toBeInTheDocument(),
    );
    expect(screen.getByText('JE-2026-000001')).toBeInTheDocument();
    expect(screen.getByText('Capital Investment')).toBeInTheDocument();
    expect(screen.getAllByText('৳1,000.00')).toHaveLength(3); // amount + running balance + closing capital
    expect(screen.getByText('৳0.00')).toBeInTheDocument(); // closing profit share
  });

  it('shows "No entries." for an empty section', async () => {
    getFounderEquityStatementMock.mockResolvedValue(statement({ profitShareEntries: [] }));
    renderPage();

    await waitFor(() => expect(screen.getByText('No entries.')).toBeInTheDocument());
  });

  it('fetches the statement for the founderId in the URL', async () => {
    getFounderEquityStatementMock.mockResolvedValue(statement({ founderId: 'f2' }));
    renderPage('f2');

    await waitFor(() => expect(getFounderEquityStatementMock).toHaveBeenCalledWith('f2'));
  });

  it('Export CSV includes both sections, straight from backend fields', async () => {
    getFounderEquityStatementMock.mockResolvedValue(statement());
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('JE-2026-000001')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Export CSV' }));

    expect(downloadCsvMock).toHaveBeenCalledWith(
      expect.stringContaining('founder-equity'),
      ['Section', 'Date', 'Reference', 'Type', 'Amount', 'Running Balance'],
      expect.arrayContaining([
        [
          'Capital',
          '2026-01-01T00:00:00.000Z',
          'JE-2026-000001',
          'Capital Investment',
          '1000.00',
          '1000.00',
        ],
      ]),
    );
  });

  it('Print calls window.print()', async () => {
    getFounderEquityStatementMock.mockResolvedValue(statement());
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('JE-2026-000001')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Print' }));

    expect(printSpy).toHaveBeenCalledOnce();
    printSpy.mockRestore();
  });
});
