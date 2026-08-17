import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  ImportCatalogDto,
  ImportMappingPreviewDto,
  ImportPlanDto,
  ImportResultDto,
} from '@nfos/shared';
import { ModeProvider } from '@/mode';
import { ImportPage } from './import-page.js';

const { catalogMock, previewMock, dryRunMock, commitMock } = vi.hoisted(() => ({
  catalogMock: vi.fn(),
  previewMock: vi.fn(),
  dryRunMock: vi.fn(),
  commitMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    importsApi: {
      getImportCatalog: catalogMock,
      previewImport: previewMock,
      dryRunImport: dryRunMock,
      commitImport: commitMock,
    },
  };
});

const CATALOG: ImportCatalogDto = {
  kinds: [
    {
      kind: 'CLIENTS',
      label: 'Customers',
      description: 'One row per customer. Only the name is required.',
      columns: [
        { field: 'name', label: 'Name', required: true },
        { field: 'phone', label: 'Phone', required: false },
      ],
    },
    {
      kind: 'TRANSACTIONS',
      label: 'Past transactions',
      description: 'One row per side of each transaction.',
      columns: [
        { field: 'reference', label: 'Reference', required: true },
        { field: 'date', label: 'Date', required: true },
      ],
    },
  ],
  unsupported: [
    {
      kind: 'PRODUCTS',
      reason:
        'This build has no products and no stock valuation behind them, so there is nothing for ' +
        'a product file to become.',
    },
  ],
};

const PREVIEW: ImportMappingPreviewDto = {
  kind: 'CLIENTS',
  fileHeaders: ['Customer', 'Mobile', 'Legacy Ref'],
  columns: CATALOG.kinds[0]!.columns,
  detected: { name: 'Customer', phone: 'Mobile' },
  unmatchedRequired: [],
  unusedHeaders: ['Legacy Ref'],
  sampleRows: [{ name: 'Nusrat Rahman', phone: '01711000000' }],
  rowCount: 2,
};

function plan(overrides: Partial<ImportPlanDto> = {}): ImportPlanDto {
  return {
    kind: 'CLIENTS',
    contentHash: 'abc123',
    fileName: 'clients.csv',
    mapping: { name: 'Customer', phone: 'Mobile' },
    rowCount: 2,
    rows: [
      { rowNumber: 2, action: 'CREATE', summary: 'Add customer Nusrat Rahman', values: {} },
      { rowNumber: 3, action: 'CREATE', summary: 'Add customer Karim Textiles', values: {} },
    ],
    issues: [],
    errorCount: 0,
    warningCount: 0,
    blocked: false,
    verdict: 'Ready to import: 2 customers from 2 rows. Nothing has been written yet.',
    ...overrides,
  };
}

function csvFile() {
  return new File(['Customer,Mobile\nNusrat Rahman,01711000000\n'], 'clients.csv', {
    type: 'text/csv',
  });
}

function renderPage() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/imports']}>
        <ModeProvider initialMode="SIMPLE">
          <ImportPage />
        </ModeProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

/** The four steps FR-200 asks for, in order, with a file at each one. */
async function reachTheMappingStep() {
  catalogMock.mockResolvedValue(CATALOG);
  previewMock.mockResolvedValue(PREVIEW);
  renderPage();
  await waitFor(() =>
    expect(screen.getByLabelText(/Spreadsheet saved as CSV/)).toBeInTheDocument(),
  );
  await userEvent.upload(screen.getByLabelText(/Spreadsheet saved as CSV/), csvFile());
  await userEvent.click(screen.getByRole('button', { name: /Read the columns/ }));
  await waitFor(() => expect(screen.getByText('3 · Check the columns')).toBeInTheDocument());
}

describe('ImportPage', () => {
  // Call records only — the mocks keep their implementations. Without this
  // a test asserting "the server was never asked" passes or fails on what
  // the test before it happened to do.
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('offers each kind, and says why the one it cannot do is missing', async () => {
    catalogMock.mockResolvedValue(CATALOG);
    renderPage();

    await waitFor(() =>
      expect(screen.getByRole('radio', { name: 'Customers' })).toBeInTheDocument(),
    );
    expect(screen.getByRole('radio', { name: 'Past transactions' })).toBeInTheDocument();
    // FR-200 names six kinds and this build does five. The sixth is stated
    // with its reason rather than quietly absent — a founder looking for it
    // needs to be told, not left to conclude the feature is broken.
    expect(screen.getByText(/no products and no stock valuation/)).toBeInTheDocument();
  });

  it("shows what auto-detection guessed, against the user's own data", async () => {
    await reachTheMappingStep();

    // The mapping, as guessed.
    expect(screen.getByLabelText(/^Name/)).toHaveValue('Customer');
    expect(screen.getByLabelText(/^Phone/)).toHaveValue('Mobile');
    // And the file's first rows READ THROUGH it, which is the only way a
    // mapping can actually be checked.
    expect(screen.getByText('Nusrat Rahman')).toBeInTheDocument();
    // Extra columns are ignored, not refused — and said so.
    expect(screen.getByText(/Not used: Legacy Ref/)).toBeInTheDocument();
  });

  it('sends the corrected mapping, not the guessed one', async () => {
    await reachTheMappingStep();
    dryRunMock.mockResolvedValue(plan());

    await userEvent.selectOptions(screen.getByLabelText(/^Phone/), 'Legacy Ref');
    await userEvent.click(screen.getByRole('button', { name: /Check the file/ }));

    await waitFor(() => expect(dryRunMock).toHaveBeenCalledTimes(1));
    expect(dryRunMock.mock.calls[0]![0]!.mapping).toEqual({
      name: 'Customer',
      phone: 'Legacy Ref',
    });
  });

  it('will not check a file until every needed column points somewhere', async () => {
    await reachTheMappingStep();

    await userEvent.selectOptions(screen.getByLabelText(/^Name/), '');

    expect(screen.getByRole('button', { name: /Check the file/ })).toBeDisabled();
    expect(screen.getByText(/Still to point at a column: Name/)).toBeInTheDocument();
    expect(dryRunMock).not.toHaveBeenCalled();
  });

  it("shows the server's verdict verbatim and every row it reported", async () => {
    await reachTheMappingStep();
    dryRunMock.mockResolvedValue(
      plan({
        blocked: true,
        errorCount: 1,
        warningCount: 1,
        verdict: 'Nothing can be imported yet. 1 of the 2 rows has a problem listed below.',
        issues: [
          {
            rowNumber: 2,
            severity: 'ERROR',
            field: 'name',
            message: 'Every customer needs a name.',
          },
          {
            rowNumber: 3,
            severity: 'WARNING',
            field: 'email',
            message: 'That does not look like an email address.',
          },
        ],
      }),
    );

    await userEvent.click(screen.getByRole('button', { name: /Check the file/ }));

    await waitFor(() =>
      expect(screen.getByText(/Nothing can be imported yet\. 1 of the 2 rows/)).toBeInTheDocument(),
    );
    expect(screen.getByText('Every customer needs a name.')).toBeInTheDocument();
    expect(screen.getByText('That does not look like an email address.')).toBeInTheDocument();
    // D6: the severity is a WORD, never a colour alone.
    expect(screen.getByText('Must fix')).toBeInTheDocument();
    expect(screen.getByText('Worth a look')).toBeInTheDocument();
  });

  it("A6: the commit button follows the server's verdict, not a count taken here", async () => {
    await reachTheMappingStep();
    // A deliberately inconsistent plan: nothing is reported and no errors
    // are counted, and the server still says the file is blocked. A screen
    // that decided for itself — by counting issues, or by reading
    // errorCount — would enable the button and offer an import the server
    // will refuse. It must read `blocked` and nothing else.
    dryRunMock.mockResolvedValue(plan({ blocked: true, errorCount: 0, issues: [] }));

    await userEvent.click(screen.getByRole('button', { name: /Check the file/ }));

    await waitFor(() =>
      expect(screen.getByRole('button', { name: /Import all 2 rows/ })).toBeDisabled(),
    );
    expect(screen.getByText(/Fix the rows above in your file/)).toBeInTheDocument();
  });

  it('imports the file and reports what landed', async () => {
    await reachTheMappingStep();
    dryRunMock.mockResolvedValue(plan());
    await userEvent.click(screen.getByRole('button', { name: /Check the file/ }));
    await waitFor(() => expect(screen.getByText(/Ready to import/)).toBeInTheDocument());

    const result: ImportResultDto = {
      ...plan(),
      importRunId: '01a0106b-0000-7000-8000-000000000000',
      createdCount: 2,
      journalEntryIds: [],
    };
    commitMock.mockResolvedValue(result);

    await userEvent.click(screen.getByRole('button', { name: /Import all 2 rows/ }));

    await waitFor(() =>
      expect(
        screen.getByText(/2 of 2 rows from clients.csv are now in your records/),
      ).toBeInTheDocument(),
    );
  });

  it("shows the server's refusal when a commit is rejected, and writes no message of its own", async () => {
    await reachTheMappingStep();
    dryRunMock.mockResolvedValue(plan());
    await userEvent.click(screen.getByRole('button', { name: /Check the file/ }));
    await waitFor(() => expect(screen.getByText(/Ready to import/)).toBeInTheDocument());

    // The case a dry-run cannot rule out: a period was closed between the
    // check and the commit. The server refuses the whole file, and the
    // screen shows what it said.
    const { ApiError } = await vi.importActual<typeof import('@/api')>('@/api');
    commitMock.mockRejectedValue(
      new ApiError(
        {
          error: {
            code: 'VALIDATION_ERROR',
            requestId: 'req-1',
            message:
              'This file cannot be imported: 2 rows have problems that must be fixed first. ' +
              'Nothing has been imported — your books are exactly as they were.',
          },
        } as never,
        400,
      ),
    );

    await userEvent.click(screen.getByRole('button', { name: /Import all 2 rows/ }));

    await waitFor(() =>
      expect(screen.getByRole('alert')).toHaveTextContent(/your books are exactly as they were/),
    );
  });

  it('clears a stale report when the file or the kind changes', async () => {
    await reachTheMappingStep();
    dryRunMock.mockResolvedValue(plan());
    await userEvent.click(screen.getByRole('button', { name: /Check the file/ }));
    await waitFor(() => expect(screen.getByText(/Ready to import/)).toBeInTheDocument());

    // A plan is about ONE file read ONE way. Leaving last file's verdict on
    // screen beside a new one is how somebody imports the wrong thing.
    await userEvent.click(screen.getByRole('radio', { name: 'Past transactions' }));

    expect(screen.queryByText(/Ready to import/)).not.toBeInTheDocument();
    expect(screen.queryByText('3 · Check the columns')).not.toBeInTheDocument();
  });

  it('renders the row report as a real table a screen reader can use (A-06)', async () => {
    await reachTheMappingStep();
    dryRunMock.mockResolvedValue(
      plan({
        blocked: true,
        errorCount: 1,
        issues: [
          {
            rowNumber: 4,
            severity: 'ERROR',
            field: 'name',
            message: 'Every customer needs a name.',
          },
        ],
      }),
    );
    await userEvent.click(screen.getByRole('button', { name: /Check the file/ }));

    await waitFor(() => expect(screen.getAllByRole('table').length).toBeGreaterThan(0));
    const issues = screen
      .getAllByRole('table')
      .find((table) => within(table).queryByText('Every customer needs a name.'))!;
    expect(within(issues).getByRole('columnheader', { name: 'Row' })).toBeInTheDocument();
    // The row number counts the header as row 1, so it matches the
    // spreadsheet the user is about to open.
    expect(within(issues).getByText('4')).toBeInTheDocument();
  });
});
