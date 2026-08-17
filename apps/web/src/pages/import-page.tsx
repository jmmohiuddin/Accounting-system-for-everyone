import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft, CircleAlert, Info, Upload } from 'lucide-react';
import type {
  ImportCatalogDto,
  ImportKindDto,
  ImportMappingDto,
  ImportMappingPreviewDto,
  ImportPlanDto,
  ImportResultDto,
} from '@nfos/shared';
import { importsApi } from '@/api';
import { ApiError } from '@/api';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Button } from '@/components/ui/button.js';
import { Label } from '@/components/ui/label.js';
import { SegmentedControl } from '@/components/ui/segmented-control.js';
import { Skeleton } from '@/components/ui/skeleton.js';

/**
 * Bringing a business's existing records in from a spreadsheet (FR-200).
 *
 * ── The shape of the screen is the shape of the requirement ────────────
 *
 * FR-200 asks for four things in order, and the screen is those four steps:
 * pick what the file is, check the columns were read correctly, read what
 * WILL happen, then let it happen. A single "import" button that did all
 * four at once would be quicker on a good file and unrecoverable on a bad
 * one.
 *
 * ── This screen decides nothing ────────────────────────────────────────
 *
 * It counts no rows, validates no cell, and writes no error message. Every
 * sentence on it — the verdict, each row's problem, the reason a kind
 * cannot be imported — is the server's, rendered verbatim (A6). The commit
 * button is disabled on `plan.blocked`, which is the server's verdict and
 * not a count this component did.
 *
 * That matters more here than on a report. A screen that decided for itself
 * whether a file looked importable would eventually say yes to a file the
 * importer says no to, and the user would be told their file was fine by
 * the same product that then refused it.
 *
 * ── Why the file is uploaded at each step ──────────────────────────────
 *
 * Nothing is stored between the steps. The user holds the file; each step
 * reads it again. See `api/endpoints/imports.ts`.
 */

type Step = 'CHOOSE' | 'MAP' | 'REVIEW' | 'DONE';

function busyMessage(error: unknown): string {
  return error instanceof ApiError ? error.message : 'Something went wrong.';
}

export function ImportPage() {
  const catalog = useQuery({
    queryKey: ['imports', 'catalog'],
    queryFn: () => importsApi.getImportCatalog(),
  });

  return (
    <div className="space-y-6 p-6">
      <Button asChild variant="ghost" size="sm" className="-ml-2">
        <Link to="/settings/business">
          <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Back to Business settings
        </Link>
      </Button>

      <header className="space-y-1">
        <h1 className="text-2xl font-semibold text-foreground">Bring in your records</h1>
        <p className="max-w-[720px] text-sm text-muted-foreground">
          Import what you already have from a spreadsheet. Nothing is written until you have seen
          exactly what will happen, and a file goes in whole or not at all — never half of it.
        </p>
      </header>

      <QueryBoundary
        isLoading={catalog.isLoading}
        isError={catalog.isError}
        error={catalog.error}
        loadingFallback={<Skeleton className="h-64 w-full" />}
      >
        {catalog.data ? <ImportWizard catalog={catalog.data} /> : null}
      </QueryBoundary>
    </div>
  );
}

function ImportWizard({ catalog }: { catalog: ImportCatalogDto }) {
  const [kind, setKind] = useState<ImportKindDto>(catalog.kinds[0]?.kind ?? 'CLIENTS');
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ImportMappingPreviewDto | null>(null);
  const [mapping, setMapping] = useState<ImportMappingDto>({});
  const [plan, setPlan] = useState<ImportPlanDto | null>(null);
  const [result, setResult] = useState<ImportResultDto | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const step: Step = result ? 'DONE' : plan ? 'REVIEW' : preview ? 'MAP' : 'CHOOSE';
  const selected = catalog.kinds.find((entry) => entry.kind === kind);

  /** Changing the kind or the file invalidates everything downstream — a
   * mapping guessed for one kind's columns means nothing for another's, and
   * a plan is about one file. Reset rather than leave a stale report on
   * screen beside a new file. */
  function restart(next: { kind?: ImportKindDto; file?: File | null }) {
    if (next.kind !== undefined) setKind(next.kind);
    if (next.file !== undefined) setFile(next.file);
    setPreview(null);
    setMapping({});
    setPlan(null);
    setResult(null);
    setError(null);
  }

  async function run<T>(action: () => Promise<T>, then: (value: T) => void) {
    setBusy(true);
    setError(null);
    try {
      then(await action());
    } catch (caught) {
      // The server's own sentence, verbatim — including the one it sends
      // when a file is refused at commit time.
      setError(busyMessage(caught));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="max-w-[1100px] space-y-6">
      {/* ── 1. What is this file? ─────────────────────────────────────── */}
      <section className="space-y-3 rounded-lg border border-border bg-card p-4">
        <h2 className="text-sm font-semibold text-foreground">1 · What are you bringing in?</h2>
        <SegmentedControl
          label="What the file holds"
          value={kind}
          onValueChange={(next) => restart({ kind: next as ImportKindDto })}
          options={catalog.kinds.map((entry) => ({ value: entry.kind, label: entry.label }))}
        />
        {selected ? (
          <p className="max-w-[720px] text-sm text-muted-foreground">{selected.description}</p>
        ) : null}

        {selected ? (
          <p className="text-xs text-muted-foreground">
            Columns read:{' '}
            {selected.columns
              .map((column) => (column.required ? `${column.label} (needed)` : column.label))
              .join(' · ')}
          </p>
        ) : null}

        {/* FR-200 names a kind this build cannot import. It is stated, with
            the reason — a founder looking for it needs to be told why it is
            absent rather than left to conclude the feature is broken. */}
        {catalog.unsupported.map((entry) => (
          <p
            key={entry.kind}
            className="flex max-w-[720px] gap-2 rounded-md border border-border p-3 text-xs text-muted-foreground"
          >
            <Info className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
            <span>{entry.reason}</span>
          </p>
        ))}
      </section>

      {/* ── 2. The file ───────────────────────────────────────────────── */}
      <section className="space-y-3 rounded-lg border border-border bg-card p-4">
        <h2 className="text-sm font-semibold text-foreground">2 · Choose the file</h2>
        <div className="space-y-1.5">
          <Label htmlFor="import-file">Spreadsheet saved as CSV</Label>
          <input
            id="import-file"
            type="file"
            accept=".csv,text/csv"
            className="block w-full text-sm text-foreground file:mr-3 file:rounded-md file:border file:border-border file:bg-background file:px-3 file:py-1.5 file:text-sm"
            onChange={(event) => restart({ file: event.target.files?.[0] ?? null })}
          />
        </div>
        <Button
          disabled={!file || busy}
          onClick={() =>
            run(
              () => importsApi.previewImport({ kind, file: file! }),
              (next) => {
                setPreview(next);
                setMapping(next.detected);
              },
            )
          }
        >
          <Upload className="mr-1.5 h-4 w-4" aria-hidden="true" />
          Read the columns
        </Button>
      </section>

      {error ? (
        <p
          role="alert"
          className="rounded-lg border border-destructive p-4 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}

      {/* ── 3. The mapping ────────────────────────────────────────────── */}
      {preview && step !== 'DONE' ? (
        <MappingStep
          preview={preview}
          mapping={mapping}
          onChange={setMapping}
          busy={busy}
          onCheck={() =>
            run(
              () => importsApi.dryRunImport({ kind, file: file!, mapping }),
              (next) => setPlan(next),
            )
          }
        />
      ) : null}

      {/* ── 4. What will happen ───────────────────────────────────────── */}
      {plan && step !== 'DONE' ? (
        <PlanStep
          plan={plan}
          busy={busy}
          onCommit={() =>
            run(
              () => importsApi.commitImport({ kind, file: file!, mapping }),
              (next) => setResult(next),
            )
          }
        />
      ) : null}

      {result ? <ResultStep result={result} onAgain={() => restart({ file: null })} /> : null}
    </div>
  );
}

function MappingStep({
  preview,
  mapping,
  onChange,
  busy,
  onCheck,
}: {
  preview: ImportMappingPreviewDto;
  mapping: ImportMappingDto;
  onChange: (next: ImportMappingDto) => void;
  busy: boolean;
  onCheck: () => void;
}) {
  const missing = preview.columns.filter((column) => column.required && !mapping[column.field]);

  return (
    <section className="space-y-4 rounded-lg border border-border bg-card p-4">
      <div>
        <h2 className="text-sm font-semibold text-foreground">3 · Check the columns</h2>
        <p className="mt-1 max-w-[720px] text-sm text-muted-foreground">
          {preview.rowCount} rows found. Each box below says which column of your file will be read
          for it. Change any that is wrong.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        {preview.columns.map((column) => (
          <div key={column.field} className="space-y-1.5">
            <Label htmlFor={`map-${column.field}`}>
              {column.label}
              {column.required ? ' (needed)' : ''}
            </Label>
            <select
              id={`map-${column.field}`}
              className="h-9 w-full rounded-md border border-border bg-background px-2 text-sm"
              value={mapping[column.field] ?? ''}
              onChange={(event) =>
                onChange({ ...mapping, [column.field]: event.target.value || null })
              }
            >
              <option value="">Not in this file</option>
              {preview.fileHeaders.map((header) => (
                <option key={header} value={header}>
                  {header}
                </option>
              ))}
            </select>
          </div>
        ))}
      </div>

      {/* The point of a preview: a mapping is far easier to check against
          data than against its own field names. */}
      {preview.sampleRows.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <caption className="sr-only">
              The first rows of your file, read through the columns above
            </caption>
            <thead>
              <tr className="border-b border-border">
                {preview.columns.map((column) => (
                  <th
                    key={column.field}
                    scope="col"
                    className="px-2 py-2 text-left text-xs font-semibold text-muted-foreground"
                  >
                    {column.label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {preview.sampleRows.map((row, index) => (
                <tr key={index} className="border-b border-border">
                  {preview.columns.map((column) => (
                    <td key={column.field} className="px-2 py-1.5">
                      {row[column.field] ?? ''}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {preview.unusedHeaders.length > 0 ? (
        <p className="text-xs text-muted-foreground">
          Not used: {preview.unusedHeaders.join(', ')}. Extra columns are ignored.
        </p>
      ) : null}

      <Button disabled={busy || missing.length > 0} onClick={onCheck}>
        Check the file
      </Button>
      {missing.length > 0 ? (
        <p className="text-sm text-muted-foreground">
          Still to point at a column: {missing.map((column) => column.label).join(', ')}.
        </p>
      ) : null}
    </section>
  );
}

function PlanStep({
  plan,
  busy,
  onCommit,
}: {
  plan: ImportPlanDto;
  busy: boolean;
  onCommit: () => void;
}) {
  return (
    <section className="space-y-4 rounded-lg border border-border bg-card p-4">
      <h2 className="text-sm font-semibold text-foreground">4 · What will happen</h2>

      {/* The server's verdict, verbatim. The border is the one place alarm
          is proportionate (C-03); the sentence carries the meaning, so the
          colour is never the only signal (D6). */}
      <p
        className={`rounded-md border p-3 text-sm ${
          plan.blocked ? 'border-destructive text-destructive' : 'border-border text-foreground'
        }`}
      >
        {plan.verdict}
      </p>

      {plan.issues.length > 0 ? (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[560px] text-sm">
            <caption className="sr-only">Every row with something to report</caption>
            <thead>
              <tr className="border-b border-border">
                <th
                  scope="col"
                  className="px-2 py-2 text-left text-xs font-semibold text-muted-foreground"
                >
                  Row
                </th>
                <th
                  scope="col"
                  className="px-2 py-2 text-left text-xs font-semibold text-muted-foreground"
                >
                  Column
                </th>
                <th
                  scope="col"
                  className="px-2 py-2 text-left text-xs font-semibold text-muted-foreground"
                >
                  What is wrong
                </th>
              </tr>
            </thead>
            <tbody>
              {plan.issues.map((issue, index) => (
                <tr key={`${issue.rowNumber}-${index}`} className="border-b border-border">
                  <td className="px-2 py-1.5 tabular-nums align-top">{issue.rowNumber}</td>
                  <td className="px-2 py-1.5 align-top text-muted-foreground">
                    {issue.field ?? '—'}
                  </td>
                  <td className="px-2 py-1.5 align-top">
                    {/* The word, never the colour alone (D6). An error and a
                        warning read differently and a reader who cannot see
                        colour must still be able to tell them apart. */}
                    <span className="mr-1.5 text-xs font-semibold uppercase text-muted-foreground">
                      {issue.severity === 'ERROR' ? 'Must fix' : 'Worth a look'}
                    </span>
                    {issue.message}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}

      {plan.rows.length > 0 ? (
        <details className="rounded-md border border-border p-3">
          <summary className="cursor-pointer text-sm font-medium">
            Everything this file would create ({plan.rows.length})
          </summary>
          <ul className="mt-2 space-y-1 text-sm text-muted-foreground">
            {plan.rows.slice(0, 200).map((row) => (
              <li key={row.rowNumber} className="tabular-nums">
                Row {row.rowNumber} — {row.summary}
              </li>
            ))}
          </ul>
        </details>
      ) : null}

      <div className="flex items-center gap-3">
        {/* Disabled on the SERVER's verdict, never on a count taken here. */}
        <Button disabled={busy || plan.blocked} onClick={onCommit}>
          Import all {plan.rowCount} rows
        </Button>
        {plan.blocked ? (
          <span className="flex items-center gap-1.5 text-sm text-muted-foreground">
            <CircleAlert className="h-4 w-4" aria-hidden="true" />
            Fix the rows above in your file, then choose it again.
          </span>
        ) : null}
      </div>
    </section>
  );
}

function ResultStep({ result, onAgain }: { result: ImportResultDto; onAgain: () => void }) {
  return (
    <section className="space-y-3 rounded-lg border border-border bg-card p-4">
      <h2 className="text-sm font-semibold text-foreground">Imported</h2>
      <p className="text-sm text-foreground">
        {result.createdCount} of {result.rowCount} rows from {result.fileName} are now in your
        records.
        {result.journalEntryIds.length > 0
          ? ` They became ${result.journalEntryIds.length} ${
              result.journalEntryIds.length === 1 ? 'transaction' : 'transactions'
            }.`
          : ''}
      </p>
      {result.warningCount > 0 ? (
        <ul className="space-y-1 text-sm text-muted-foreground">
          {result.issues.map((issue, index) => (
            <li key={`${issue.rowNumber}-${index}`}>
              Row {issue.rowNumber}: {issue.message}
            </li>
          ))}
        </ul>
      ) : null}
      <Button variant="outline" onClick={onAgain}>
        Bring in another file
      </Button>
    </section>
  );
}
