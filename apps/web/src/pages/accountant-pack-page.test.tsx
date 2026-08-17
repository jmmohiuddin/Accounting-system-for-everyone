import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AccountantPackDto, PackDocumentDto, PackMemberDto } from '@nfos/shared';
import { ModeProvider, describeTier1Violations, findTier1Violations, type Mode } from '@/mode';
import { installLocalStorageStub } from '@/mode/test-local-storage.js';
import { AccountantPackPage } from './accountant-pack-page.js';

installLocalStorageStub();

/**
 * jsdom implements no object URLs, and FR-204's data export creates one to
 * hand the file to the browser. Without this stub that download rejects
 * after its test has already finished: every test still reports as passing
 * and the RUN still exits non-zero, which is the kind of red that gets
 * ignored until it is hiding a real failure.
 */
beforeAll(() => {
  Object.defineProperty(URL, 'createObjectURL', {
    value: vi.fn(() => 'blob:stub'),
    writable: true,
    configurable: true,
  });
  Object.defineProperty(URL, 'revokeObjectURL', {
    value: vi.fn(),
    writable: true,
    configurable: true,
  });
});

const { getAccountantPackMock, getDataExportMock, downloadArchiveMock, downloadCsvMock } =
  vi.hoisted(() => ({
    getAccountantPackMock: vi.fn(),
    getDataExportMock: vi.fn(),
    downloadArchiveMock: vi.fn(),
    downloadCsvMock: vi.fn(),
  }));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    exportsApi: {
      getAccountantPack: getAccountantPackMock,
      getDataExport: getDataExportMock,
      downloadAccountantPackArchive: downloadArchiveMock,
    },
  };
});
vi.mock('@/lib/csv-export.js', async () => {
  const actual = await vi.importActual<typeof import('@/lib/csv-export.js')>('@/lib/csv-export.js');
  return { ...actual, downloadCsv: downloadCsvMock };
});

function member(overrides: Partial<PackMemberDto> = {}): PackMemberDto {
  return {
    id: 'trial-balance-adjusted',
    title: 'Adjusted Trial Balance',
    status: 'INCLUDED',
    filename: 'trial-balance-adjusted.csv',
    rowCount: 4,
    coverage: 'as at 2026-09-30',
    reason: null,
    caveats: [],
    ...overrides,
  };
}

function document(overrides: Partial<PackDocumentDto> = {}): PackDocumentDto {
  return {
    id: 'trial-balance-adjusted',
    title: 'Adjusted Trial Balance',
    filename: 'trial-balance-adjusted.csv',
    coverage: 'as at 2026-09-30',
    headers: ['Row', 'Code', 'Account', 'Debit', 'Credit'],
    rows: [['Line', '1100', 'Cash at Bank', '7850.00', '0.00']],
    ...overrides,
  };
}

const MANIFEST_DOCUMENT = document({
  id: 'manifest',
  title: 'What is in this pack',
  filename: 'manifest.csv',
  headers: ['Row', 'Item', 'Status'],
  rows: [['Item', 'Adjusted Trial Balance', 'INCLUDED']],
});

function pack(overrides: Partial<AccountantPackDto['manifest']> = {}): AccountantPackDto {
  return {
    manifest: {
      packVersion: 1,
      generatedAt: '2026-09-30T10:00:00.000Z',
      periodStart: '2026-09-01T00:00:00.000Z',
      periodEnd: '2026-09-30T23:59:59.999Z',
      basis: 'ACCRUAL',
      basisNote: 'Accrual basis — revenue when it is earned, expenses when they are incurred.',
      members: [
        member(),
        member({
          id: 'depreciation-schedule',
          title: 'Depreciation Schedule',
          status: 'ABSENT',
          filename: null,
          rowCount: null,
          coverage: null,
          reason: 'No depreciation engine exists in this build.',
        }),
      ],
      tieOuts: [
        { label: 'The Balance Sheet balances', agrees: true, verdict: 'Assets equal the rest.' },
      ],
      complete: true,
      completenessStatement: 'This pack covers 2026-09-01 to 2026-09-30 and contains 1 document.',
      ...overrides,
    },
    documents: [MANIFEST_DOCUMENT, document()],
  };
}

function renderPage(mode: Mode = 'ACCOUNTING') {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <ModeProvider initialMode={mode}>
          <AccountantPackPage />
        </ModeProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

// Call counts are load-bearing below ("does not fetch a pack it is not
// going to show"), and a spy carrying another test's calls would make that
// assertion pass or fail for reasons that have nothing to do with it.
beforeEach(() => {
  vi.clearAllMocks();
});

describe('AccountantPackPage (FR-203)', () => {
  it('leads with the pack’s own account of what is in it', async () => {
    getAccountantPackMock.mockResolvedValue(pack());
    renderPage();

    await waitFor(() => expect(screen.getByText('This pack is complete')).toBeInTheDocument());
    expect(screen.getByText(/This pack covers 2026-09-01 to 2026-09-30/)).toBeInTheDocument();
  });

  /**
   * FR-203's clause. The moment to say a document is missing is BEFORE the
   * founder sends the files on, not in a footnote under a button they have
   * already pressed.
   */
  it('names a deliberately absent document, with the reason, on screen', async () => {
    getAccountantPackMock.mockResolvedValue(pack());
    renderPage();

    await waitFor(() => expect(screen.getByText('Depreciation Schedule')).toBeInTheDocument());
    const row = screen.getByText('Depreciation Schedule').closest('tr')!;
    expect(within(row).getByText('Not in this build')).toBeInTheDocument();
    expect(
      within(row).getByText('No depreciation engine exists in this build.'),
    ).toBeInTheDocument();
    // No download for something that is not there.
    expect(within(row).queryByRole('button')).toBeNull();
  });

  it('treats a deliberate absence as complete, and a failure as an alert', async () => {
    getAccountantPackMock.mockResolvedValue(
      pack({
        complete: false,
        completenessStatement: '1 document could NOT be produced (Verification Report).',
        members: [
          member(),
          member({
            id: 'verification-report',
            title: 'Verification Report',
            status: 'UNAVAILABLE',
            filename: null,
            rowCount: null,
            coverage: null,
            reason: 'Could not be produced: the engine timed out.',
          }),
        ],
      }),
    );
    renderPage();

    await waitFor(() => expect(screen.getByRole('alert')).toBeInTheDocument());
    expect(screen.getByText('This pack is incomplete')).toBeInTheDocument();
    // A fault and a documented limitation must not read the same.
    expect(screen.getByText('Could not be produced')).toBeInTheDocument();
    expect(screen.getByText('Could not be produced: the engine timed out.')).toBeInTheDocument();
  });

  it('shows each included document with what it covers and how big it is', async () => {
    getAccountantPackMock.mockResolvedValue(pack());
    renderPage();

    await waitFor(() => expect(screen.getByText('Adjusted Trial Balance')).toBeInTheDocument());
    const row = screen.getByText('Adjusted Trial Balance').closest('tr')!;
    expect(within(row).getByText('In the pack')).toBeInTheDocument();
    expect(within(row).getByText('as at 2026-09-30')).toBeInTheDocument();
    expect(within(row).getByText('4')).toBeInTheDocument();
  });

  it('saves one document on its own, under the filename the backend gave it', async () => {
    getAccountantPackMock.mockResolvedValue(pack());
    renderPage();

    await waitFor(() => expect(screen.getByText('Adjusted Trial Balance')).toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: 'Download Adjusted Trial Balance' }));

    const [filename, headers, rows] = downloadCsvMock.mock.calls.at(-1)!;
    expect(filename).toBe('trial-balance-adjusted.csv');
    expect(headers).toEqual(['Row', 'Code', 'Account', 'Debit', 'Credit']);
    expect(rows).toEqual([['Line', '1100', 'Cash at Bank', '7850.00', '0.00']]);
  });

  /**
   * FR-203's "one download". The archive is written and streamed by the
   * server — this screen asks for it and nothing more, which is why there
   * is no client-side assembly left to test here.
   */
  it('asks the server for the whole pack as ONE archive', async () => {
    getAccountantPackMock.mockResolvedValue(pack());
    downloadArchiveMock.mockResolvedValue(undefined);
    renderPage();

    await waitFor(() => expect(screen.getByText('Adjusted Trial Balance')).toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: /Download the whole pack/ }));

    // Both the period and the filename come from the PACK's own manifest,
    // never from the date inputs: while a new period is being typed the two
    // disagree, and a file named for a period it does not contain is worse
    // than one with an awkward name.
    expect(downloadArchiveMock).toHaveBeenCalledWith(
      { startDate: '2026-09-01', endDate: '2026-09-30' },
      'accountant-pack-2026-09-01-to-2026-09-30.zip',
    );
    // Nothing was assembled on this side.
    expect(downloadCsvMock).not.toHaveBeenCalled();
  });

  it('says so when the archive could not be produced, rather than saving half a zip', async () => {
    getAccountantPackMock.mockResolvedValue(pack());
    const { ApiError } = await import('@/api');
    downloadArchiveMock.mockRejectedValue(
      new ApiError({ error: { code: 'INTERNAL_ERROR', message: 'Boom', requestId: 'r1' } }, 500),
    );
    renderPage();

    await waitFor(() => expect(screen.getByText('Adjusted Trial Balance')).toBeInTheDocument());
    await userEvent.click(screen.getByRole('button', { name: /Download the whole pack/ }));

    // A truncated zip opens as a corrupt file rather than as an error, so a
    // failure has to be said out loud.
    await waitFor(() =>
      expect(
        screen.getByText('That did not work. Nothing was downloaded — try again.'),
      ).toBeInTheDocument(),
    );
  });

  it('carries the tie-outs the statements assert about each other', async () => {
    getAccountantPackMock.mockResolvedValue(pack());
    renderPage();

    await waitFor(() => expect(screen.getByText(/The Balance Sheet balances/)).toBeInTheDocument());
    expect(screen.getByText(/Assets equal the rest\./)).toBeInTheDocument();
  });

  it('states the basis the whole pack is on', async () => {
    getAccountantPackMock.mockResolvedValue(pack());
    renderPage();
    await waitFor(() => expect(screen.getByText(/Accrual basis/)).toBeInTheDocument());
  });

  it('shows an error alert when the pack fails to load', async () => {
    const { ApiError } = await import('@/api');
    getAccountantPackMock.mockRejectedValue(
      new ApiError({ error: { code: 'INTERNAL_ERROR', message: 'Boom', requestId: 'r1' } }, 500),
    );
    renderPage();

    await waitFor(() => expect(screen.getByText("Couldn't load this")).toBeInTheDocument());
  });

  describe('FR-204 — the full data export', () => {
    it('does not fetch every record until it is asked for', async () => {
      getAccountantPackMock.mockResolvedValue(pack());
      renderPage();

      await waitFor(() => expect(screen.getByText('Adjusted Trial Balance')).toBeInTheDocument());
      // The largest response the API can produce. Nobody wants it as a
      // side effect of opening a screen.
      expect(getDataExportMock).not.toHaveBeenCalled();
      expect(screen.getByRole('button', { name: /Download all my data/ })).toBeEnabled();
    });

    it('fetches it when asked', async () => {
      getAccountantPackMock.mockResolvedValue(pack());
      getDataExportMock.mockResolvedValue({
        format: { name: 'nimikh-books-data-export', version: 1 },
        generatedAt: '2026-09-30T10:00:00.000Z',
        rowCounts: { accounts: 1 },
        tables: { accounts: [{ id: 'a1' }] },
      });
      renderPage();

      await waitFor(() => expect(screen.getByText('Adjusted Trial Balance')).toBeInTheDocument());
      await userEvent.click(screen.getByRole('button', { name: /Download all my data/ }));

      await waitFor(() => expect(getDataExportMock).toHaveBeenCalledTimes(1));
    });

    it('says what it does and does not contain, before it is pressed', async () => {
      getAccountantPackMock.mockResolvedValue(pack());
      renderPage();

      await waitFor(() =>
        expect(screen.getByText(/Nothing financial is held back/)).toBeInTheDocument(),
      );
      expect(
        screen.getByText(/password and second-factor secret are not included/),
      ).toBeInTheDocument();
    });
  });
});

/**
 * V-01. The screen refuses in place in Simple mode, and the refusal itself
 * is guarded — the copy is written to describe what the screen DOES
 * without naming any of it, because naming it would leak the exact terms
 * the refusal exists to keep off the screen.
 */
describe('AccountantPackPage in Simple mode', () => {
  it('refuses in place rather than rendering documents named in bookkeeping words', async () => {
    getAccountantPackMock.mockResolvedValue(pack());
    renderPage('SIMPLE');

    expect(await screen.findByText('This one is written for bookkeepers')).toBeInTheDocument();
    expect(screen.queryByText('Adjusted Trial Balance')).toBeNull();
  });

  it('does not fetch a pack it is not going to show', async () => {
    getAccountantPackMock.mockResolvedValue(pack());
    renderPage('SIMPLE');

    await screen.findByText('This one is written for bookkeepers');
    expect(getAccountantPackMock).not.toHaveBeenCalled();
  });

  it('the refusal itself carries no Tier 1 term', async () => {
    getAccountantPackMock.mockResolvedValue(pack());
    const { container } = renderPage('SIMPLE');

    await screen.findByText('This one is written for bookkeepers');
    const violations = findTier1Violations(container);
    expect(violations, describeTier1Violations(violations)).toEqual([]);
  });
});
