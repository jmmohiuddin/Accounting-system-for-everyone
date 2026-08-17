import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import type { VatSummaryDto } from '@nfos/shared';
import { firstOfCurrentMonthIso, todayIso } from '@/lib/current-month.js';
import { ModeProvider } from '@/mode';
import { VatSummaryReportPage } from './vat-summary-report-page.js';

const { getVatSummaryMock } = vi.hoisted(() => ({ getVatSummaryMock: vi.fn() }));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return { ...actual, reportsApi: { getVatSummary: getVatSummaryMock } };
});

const { downloadCsvMock } = vi.hoisted(() => ({ downloadCsvMock: vi.fn() }));
vi.mock('@/lib/csv-export.js', () => ({ downloadCsv: downloadCsvMock }));

const { useThemeMock } = vi.hoisted(() => ({ useThemeMock: vi.fn() }));
vi.mock('@/providers', async () => {
  const actual = await vi.importActual<typeof import('@/providers')>('@/providers');
  return { ...actual, useTheme: useThemeMock };
});

function report(overrides: Partial<VatSummaryDto> = {}): VatSummaryDto {
  return {
    startDate: '2026-07-01T00:00:00.000Z',
    endDate: '2026-07-28T23:59:59.999Z',
    vatCollected: '950.00',
    vatPayableBalance: '4200.00',
    ...overrides,
  };
}

function renderPage() {
  useThemeMock.mockReturnValue({ resolvedTheme: 'light', setTheme: vi.fn() });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      {/* The page renders through the statement chrome, which reads the
          mode. Accounting, because this suite asserts the Accounting
          wording; §13.3's Simple wording is the mode system's own suite. */}
      <ModeProvider initialMode="ACCOUNTING">
        <MemoryRouter initialEntries={['/reports/vat-summary']}>
          <VatSummaryReportPage />
        </MemoryRouter>
      </ModeProvider>
    </QueryClientProvider>,
  );
}

describe('VatSummaryReportPage', () => {
  it('defaults the date range to the current calendar month, start to today', async () => {
    getVatSummaryMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() =>
      expect(getVatSummaryMock).toHaveBeenCalledWith(firstOfCurrentMonthIso(), todayIso()),
    );
    expect(screen.getByLabelText('Start date')).toHaveValue(firstOfCurrentMonthIso());
    expect(screen.getByLabelText('End date')).toHaveValue(todayIso());
  });

  it('renders VAT collected and the current VAT Payable balance', async () => {
    getVatSummaryMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() => expect(screen.getByText('৳ 950.00')).toBeInTheDocument());
    expect(screen.getByText('VAT collected in period')).toBeInTheDocument();
    expect(screen.getByText('৳ 4,200.00')).toBeInTheDocument();
    expect(screen.getByText('Current VAT Payable balance')).toBeInTheDocument();
  });

  it('changing the date range refetches with the new dates', async () => {
    getVatSummaryMock.mockResolvedValue(report());
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('৳ 950.00')).toBeInTheDocument());
    getVatSummaryMock.mockClear();
    getVatSummaryMock.mockResolvedValue(report({ startDate: '2026-06-01T00:00:00.000Z' }));

    const startInput = screen.getByLabelText('Start date');
    await user.clear(startInput);
    await user.type(startInput, '2026-06-01');

    await waitFor(() => expect(getVatSummaryMock).toHaveBeenCalledWith('2026-06-01', todayIso()));
  });

  it('Export CSV passes the period and both figures, never recomputed', async () => {
    getVatSummaryMock.mockResolvedValue(report());
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('৳ 950.00')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Export CSV' }));

    expect(downloadCsvMock).toHaveBeenCalledWith(
      expect.stringContaining('vat-summary'),
      ['Field', 'Value'],
      [
        ['Period start', '2026-07-01T00:00:00.000Z'],
        ['Period end', '2026-07-28T23:59:59.999Z'],
        ['VAT collected in period', '950.00'],
        ['Current VAT Payable balance', '4200.00'],
      ],
    );
  });

  it('Print calls window.print()', async () => {
    getVatSummaryMock.mockResolvedValue(report());
    const printSpy = vi.spyOn(window, 'print').mockImplementation(() => {});
    const user = userEvent.setup();
    renderPage();

    await waitFor(() => expect(screen.getByText('৳ 950.00')).toBeInTheDocument());
    await user.click(screen.getByRole('button', { name: 'Print' }));

    expect(printSpy).toHaveBeenCalledOnce();
    printSpy.mockRestore();
  });
});

describe('VatSummaryReportPage — statement rules', () => {
  it('INV-18: states its basis and its period, which it previously stated neither of', async () => {
    getVatSummaryMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() => expect(screen.getByText('৳ 950.00')).toBeInTheDocument());
    expect(
      screen.getByText(/For the period 1 July 2026 to 28 July 2026 · Accrual basis/),
    ).toBeInTheDocument();
  });

  it('§7.2 / P-03: the footer says when the figures were generated, with a timezone', async () => {
    getVatSummaryMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() => expect(screen.getByText('৳ 950.00')).toBeInTheDocument());
    expect(screen.getByText(/^Generated .+ UTC\.$/)).toBeInTheDocument();
  });

  it('N-02: both figures sit in a right-aligned money column, not in two cards', async () => {
    getVatSummaryMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() => expect(screen.getByText('৳ 950.00')).toBeInTheDocument());
    const cell = screen.getByText('৳ 950.00').closest('td');
    expect(cell?.className).toContain('text-right');
    expect(cell?.className).toContain('tabular-nums');
  });

  it('says the balance is not bounded by the period — the two figures are on different clocks', async () => {
    getVatSummaryMock.mockResolvedValue(report());
    renderPage();

    await waitFor(() => expect(screen.getByText('৳ 4,200.00')).toBeInTheDocument());
    expect(screen.getByText(/it is not bounded by the period above/)).toBeInTheDocument();
  });
});
