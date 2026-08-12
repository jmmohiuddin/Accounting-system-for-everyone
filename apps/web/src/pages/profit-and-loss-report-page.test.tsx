import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { ProfitAndLossDto } from '@nfos/shared';
import { firstOfCurrentMonthIso, todayIso } from '@/lib/current-month.js';
import { ProfitAndLossReportPage } from './profit-and-loss-report-page.js';

const { getProfitAndLossMock } = vi.hoisted(() => ({ getProfitAndLossMock: vi.fn() }));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return { ...actual, reportsApi: { getProfitAndLoss: getProfitAndLossMock } };
});

const { useThemeMock } = vi.hoisted(() => ({ useThemeMock: vi.fn() }));
vi.mock('@/providers', async () => {
  const actual = await vi.importActual<typeof import('@/providers')>('@/providers');
  return { ...actual, useTheme: useThemeMock };
});

const { downloadCsvMock } = vi.hoisted(() => ({ downloadCsvMock: vi.fn() }));
vi.mock('@/lib/csv-export.js', () => ({ downloadCsv: downloadCsvMock }));

function report(overrides: Partial<ProfitAndLossDto> = {}): ProfitAndLossDto {
  return {
    startDate: '2026-07-01T00:00:00.000Z',
    endDate: '2026-07-28T23:59:59.999Z',
    revenueLines: [{ accountCode: '4100', accountName: 'Project Revenue', amount: '10000.00' }],
    totalRevenue: '10000.00',
    expenseLines: [{ accountCode: '6100', accountName: 'Facilities', amount: '4000.00' }],
    totalExpense: '4000.00',
    operatingProfit: '6000.00',
    otherIncomeLines: [{ accountCode: '7300', accountName: 'Interest Income', amount: '500.00' }],
    totalOtherIncome: '500.00',
    otherExpenseLines: [],
    totalOtherExpense: '0.00',
    netProfit: '6500.00',
    ...overrides,
  };
}

function renderPage() {
  useThemeMock.mockReturnValue({ resolvedTheme: 'light', setTheme: vi.fn() });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/reports/profit-and-loss']}>
        <ProfitAndLossReportPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('ProfitAndLossReportPage', () => {
  it('defaults the date range to the current calendar month, start to today', async () => {
    getProfitAndLossMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() =>
      expect(getProfitAndLossMock).toHaveBeenCalledWith(firstOfCurrentMonthIso(), todayIso()),
    );
    expect(screen.getByLabelText('Start date')).toHaveValue(firstOfCurrentMonthIso());
    expect(screen.getByLabelText('End date')).toHaveValue(todayIso());
  });

  it('renders Revenue, Expenses, Operating Profit, Other Income, Other Expense, and Net Profit', async () => {
    getProfitAndLossMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() => expect(screen.getByText('Project Revenue')).toBeInTheDocument());
    expect(screen.getByText('Facilities')).toBeInTheDocument();
    expect(screen.getByText('Interest Income')).toBeInTheDocument();
    expect(screen.getByText('Operating Profit')).toBeInTheDocument();
    expect(screen.getByText('৳6,000.00')).toBeInTheDocument();
    expect(screen.getByText('Net Profit / Loss')).toBeInTheDocument();
    expect(screen.getByText('৳6,500.00')).toBeInTheDocument();
  });

  it('shows an honest empty message for a section with no lines, not an empty table', async () => {
    getProfitAndLossMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() => expect(screen.getByText('Project Revenue')).toBeInTheDocument());
    expect(screen.getByText('No other expense in this period.')).toBeInTheDocument();
  });

  it('changing the date range refetches with the new dates', async () => {
    getProfitAndLossMock.mockResolvedValue(report());
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Project Revenue')).toBeInTheDocument());
    getProfitAndLossMock.mockClear();
    getProfitAndLossMock.mockResolvedValue(report({ startDate: '2026-06-01T00:00:00.000Z' }));

    const startInput = screen.getByLabelText('Start date');
    await user.clear(startInput);
    await user.type(startInput, '2026-06-01');

    await waitFor(() =>
      expect(getProfitAndLossMock).toHaveBeenCalledWith('2026-06-01', todayIso()),
    );
  });

  it('Export CSV passes every section plus the summary rows, never recomputed figures', async () => {
    getProfitAndLossMock.mockResolvedValue(report());
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Project Revenue')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Export CSV' }));

    expect(downloadCsvMock).toHaveBeenCalledWith(
      expect.stringContaining('profit-and-loss'),
      ['Section', 'Code', 'Line', 'Amount'],
      expect.arrayContaining([
        ['Revenue', '4100', 'Project Revenue', '10000.00'],
        ['Revenue', '', 'Total Revenue', '10000.00'],
        ['', '', 'Operating Profit', '6000.00'],
        ['', '', 'Net Profit / Loss', '6500.00'],
      ]),
    );
  });

  it('Print calls window.print()', async () => {
    getProfitAndLossMock.mockResolvedValue(report());
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('Project Revenue')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Print' }));

    expect(printSpy).toHaveBeenCalledOnce();
    printSpy.mockRestore();
  });
});
