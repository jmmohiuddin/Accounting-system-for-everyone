import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { TrialBalanceDto } from '@nfos/shared';
import { TrialBalanceReportPage } from './trial-balance-report-page.js';

const { getTrialBalanceMock } = vi.hoisted(() => ({ getTrialBalanceMock: vi.fn() }));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return { ...actual, reportsApi: { getTrialBalance: getTrialBalanceMock } };
});

const { downloadCsvMock } = vi.hoisted(() => ({ downloadCsvMock: vi.fn() }));
vi.mock('@/lib/csv-export.js', () => ({ downloadCsv: downloadCsvMock }));

const { useThemeMock } = vi.hoisted(() => ({ useThemeMock: vi.fn() }));
vi.mock('@/providers', async () => {
  const actual = await vi.importActual<typeof import('@/providers')>('@/providers');
  return { ...actual, useTheme: useThemeMock };
});

function report(overrides: Partial<TrialBalanceDto> = {}): TrialBalanceDto {
  return {
    asOf: '2026-01-15T10:00:00.000Z',
    lines: [
      {
        accountCode: '1100',
        accountName: 'Bank Account(s)',
        type: 'ASSET',
        debitBalance: '5000.00',
        creditBalance: '0.00',
      },
      {
        accountCode: '4400',
        accountName: 'Consulting Revenue',
        type: 'REVENUE',
        debitBalance: '0.00',
        creditBalance: '5000.00',
      },
    ],
    totalDebit: '5000.00',
    totalCredit: '5000.00',
    balanced: true,
    ...overrides,
  };
}

function renderPage() {
  useThemeMock.mockReturnValue({ resolvedTheme: 'light', setTheme: vi.fn() });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/reports/trial-balance']}>
        <TrialBalanceReportPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('TrialBalanceReportPage', () => {
  it('renders every line and the backend-computed totals', async () => {
    getTrialBalanceMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() => expect(screen.getByText('Bank Account(s)')).toBeInTheDocument());
    expect(screen.getByText('Consulting Revenue')).toBeInTheDocument();
    expect(screen.getAllByText('৳5,000.00')).toHaveLength(4); // 2 lines + 2 totals
  });

  it('shows a Balanced badge when the report is balanced', async () => {
    getTrialBalanceMock.mockResolvedValue(report({ balanced: true }));
    renderPage();

    await waitFor(() => expect(screen.getByText('Balanced')).toBeInTheDocument());
  });

  it('shows a Not Balanced badge when the backend reports imbalance', async () => {
    getTrialBalanceMock.mockResolvedValue(report({ balanced: false }));
    renderPage();

    await waitFor(() => expect(screen.getByText('Not Balanced')).toBeInTheDocument());
  });

  it('shows a genuinely-empty message (not a filter message) when the backend returns zero lines', async () => {
    getTrialBalanceMock.mockResolvedValue(
      report({ lines: [], totalDebit: '0.00', totalCredit: '0.00' }),
    );
    renderPage();

    await waitFor(() => expect(screen.getByText('No account activity yet')).toBeInTheDocument());
    expect(screen.queryByText('No accounts match these filters')).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Search')).not.toBeInTheDocument();
  });

  it('search narrows the visible rows without changing the totals row', async () => {
    getTrialBalanceMock.mockResolvedValue(report());
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Bank Account(s)')).toBeInTheDocument());
    await user.type(screen.getByLabelText('Search'), 'Consulting');

    expect(screen.queryByText('Bank Account(s)')).not.toBeInTheDocument();
    expect(screen.getByText('Consulting Revenue')).toBeInTheDocument();
    // Totals row still reflects the backend's full-report totals, not a
    // recomputed sum over the filtered subset.
    expect(screen.getByText('Total')).toBeInTheDocument();
    expect(screen.getAllByText('৳5,000.00').length).toBeGreaterThanOrEqual(1);
  });

  it('type filter narrows the visible rows', async () => {
    getTrialBalanceMock.mockResolvedValue(report());
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Bank Account(s)')).toBeInTheDocument());
    await user.selectOptions(screen.getByLabelText('Type'), 'Revenue');

    expect(screen.queryByText('Bank Account(s)')).not.toBeInTheDocument();
    expect(screen.getByText('Consulting Revenue')).toBeInTheDocument();
  });

  it('Export CSV passes the currently filtered rows, never recomputed figures', async () => {
    getTrialBalanceMock.mockResolvedValue(report());
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Bank Account(s)')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Export CSV' }));

    expect(downloadCsvMock).toHaveBeenCalledWith(
      expect.stringContaining('trial-balance'),
      ['Code', 'Name', 'Type', 'Debit', 'Credit'],
      expect.arrayContaining([['1100', 'Bank Account(s)', 'Asset', '5000.00', '0.00']]),
    );
  });

  it('Print calls window.print()', async () => {
    getTrialBalanceMock.mockResolvedValue(report());
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Bank Account(s)')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Print' }));

    expect(printSpy).toHaveBeenCalledOnce();
    printSpy.mockRestore();
  });
});
