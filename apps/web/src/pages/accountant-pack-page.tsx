import { useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, CheckCircle2, Database, Download, FileText } from 'lucide-react';
import type { AccountantPackDto, PackMemberDto } from '@nfos/shared';
import { useAccountantPack, useDataExport } from '@/query';
import { QueryBoundary } from '@/components/query-boundary.js';
import { Button } from '@/components/ui/button.js';
import { Badge } from '@/components/ui/badge.js';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import { Skeleton } from '@/components/ui/skeleton.js';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table.js';
import { StatementModeProvider } from '@/components/statements';
import { AccountingOnlyPanel } from '@/components/accounting-only-panel.js';
import { useMode } from '@/mode';
import { downloadCsv } from '@/lib/csv-export.js';
import { firstOfCurrentMonthIso, todayIso } from '@/lib/current-month.js';

/**
 * The Accountant Pack (FR-203) and the full data export (FR-204).
 *
 * ── What this screen is for ────────────────────────────────────────────
 *
 * One download, for any period, containing everything an accountant asks
 * for at period end. The assembly is entirely the backend's — which
 * documents, what is in them, and what is deliberately not — and this page
 * renders that account and writes the files. It computes nothing, and it
 * decides nothing about the pack's contents: a client that filtered the
 * pack would be a second, unowned answer to "what is in an accountant
 * pack".
 *
 * ── Why the manifest is the first thing on the screen ──────────────────
 *
 * FR-203's clause is that the pack never claims to contain a schedule for
 * an engine that does not exist. Keeping that promise means SAYING what is
 * absent, and the moment to say it is before the founder sends the files
 * on — not in a footnote under a download button they have already
 * pressed. So the manifest table leads, `ABSENT` rows carry their reason,
 * and an `UNAVAILABLE` row (a report that failed) is an alert rather than
 * a status chip, because those two mean opposite things.
 *
 * ── Mode ───────────────────────────────────────────────────────────────
 *
 * It refuses IN PLACE in Simple mode, with its own copy — the pattern
 * `/close`, `/adjustments` and the three schedule registers use, not the
 * statements' central route gate. The reason is the same one
 * `app-routes.tsx` gives for those: the central gate acts on the
 * statements module's list of STATEMENTS, and this is a workflow, so both
 * the list and its generic wording ("it lays every category out in the
 * two-column form a bookkeeper checks") would be wrong here.
 *
 * Why it is refused at all: every document title, every absence reason and
 * the completeness statement are generated SERVER-side in accounting
 * vocabulary, and they are the names of FILES a founder is about to send
 * to a real accountant. Paraphrasing them client-side would misname the
 * files; rendering them would put four Tier 1 terms on the screen. §13.3's
 * own resolution for exactly this case is to hide the surface rather than
 * paraphrase it.
 *
 * That is a limitation of THIS version, not a decision that a Simple-mode
 * owner should not be able to send their books to an accountant — see the
 * note reported alongside this screen.
 */

function PackSkeleton() {
  return (
    <div className="space-y-2" role="status" aria-label="Loading the Accountant Pack">
      <Skeleton className="h-6 w-48" />
      <Skeleton className="h-64 w-full" />
    </div>
  );
}

/**
 * The whole pack as ONE rectangular CSV.
 *
 * ── Why one file, and why this shape ───────────────────────────────────
 *
 * FR-203 says "one download". Ten separate saves is not one download, and
 * a browser asked to write ten files in a row prompts or blocks. A zip
 * would be the right answer and needs an archiving dependency, which is
 * not this screen's decision to make — so this is the shape that needs
 * none and loses nothing.
 *
 * Every document in the pack already leads with a `Row` column naming what
 * each row IS (Line, Total, Note, Opening…), so one `Document` column in
 * front of it makes the whole pack filterable in a spreadsheet: pick a
 * document, and its own header row and data are contiguous beneath it.
 * Each block restates its real column names as a `HEADER` row, because the
 * documents genuinely have different columns and a single union header
 * would put figures under headings they do not belong to — which is the
 * one thing a financial export must never do.
 *
 * Rows are padded to the widest document, never truncated: a short row in
 * a CSV silently shifts every value after it into the wrong column.
 *
 * Nothing here computes. Every cell is a string the backend produced.
 */
export function packToCombinedCsv(pack: AccountantPackDto): {
  headers: string[];
  rows: string[][];
} {
  const width = pack.documents.reduce(
    (widest, document) => Math.max(widest, document.headers.length),
    0,
  );
  const pad = (cells: string[]): string[] => [
    ...cells,
    ...Array.from({ length: width - cells.length }, () => ''),
  ];

  const headers = [
    'Document',
    'Row',
    ...Array.from({ length: Math.max(width - 1, 0) }, (_, index) => `Value ${index + 1}`),
  ];

  const rows: string[][] = [];
  for (const document of pack.documents) {
    // The block's own column names, as data, so a reader scrolling to a
    // document knows what its columns mean without leaving the file.
    rows.push([document.title, 'HEADER', ...pad(document.headers).slice(1)]);
    for (const row of document.rows) {
      rows.push([document.title, ...pad(row)]);
    }
  }

  return { headers, rows };
}

export function AccountantPackPage() {
  const { mode } = useMode();
  const isAccounting = mode === 'ACCOUNTING';
  const [startDate, setStartDate] = useState(firstOfCurrentMonthIso());
  const [endDate, setEndDate] = useState(todayIso());
  // Not fetched at all while the screen is refused: a pack is the most
  // expensive read in the product, and nothing on the refusal needs it.
  const {
    data: pack,
    isLoading,
    isError,
    error,
  } = useAccountantPack(isAccounting ? { startDate, endDate } : { startDate: '', endDate: '' });
  const dataExport = useDataExport();

  function downloadWholePack() {
    if (!pack) return;
    const csv = packToCombinedCsv(pack);
    // Named from the PACK's own period, not from the date inputs. The two
    // differ for as long as a new period is being typed and the previous
    // pack is still on screen, and a file named for a period it does not
    // contain is worse than one with an awkward name.
    const from = pack.manifest.periodStart.slice(0, 10);
    const to = pack.manifest.periodEnd.slice(0, 10);
    downloadCsv(`accountant-pack-${from}-to-${to}.csv`, csv.headers, csv.rows);
  }

  function downloadDocument(id: string) {
    const document = pack?.documents.find((entry) => entry.id === id);
    if (!document) return;
    downloadCsv(document.filename, document.headers, document.rows);
  }

  /**
   * FR-204. Fetched only when asked — it is the largest response the API
   * can produce — and written as a JSON file, because the format IS JSON:
   * exact decimals are tagged objects that a CSV cell could not carry
   * without losing the distinction between a number and a money amount.
   */
  async function downloadData() {
    const result = await dataExport.refetch();
    if (!result.data) return;
    const blob = new Blob([JSON.stringify(result.data, null, 2)], {
      type: 'application/json;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = window.document.createElement('a');
    link.href = url;
    link.download = `nimikh-books-data-${todayIso()}.json`;
    window.document.body.appendChild(link);
    link.click();
    window.document.body.removeChild(link);
    URL.revokeObjectURL(url);
  }

  if (!isAccounting) {
    return (
      <AccountingOnlyPanel what="It gathers up every summary a professional needs at the end of a period, and each one is named the way they name it — so this version can only say what is in it in their own words." />
    );
  }

  return (
    <StatementModeProvider mode="ACCOUNTING">
      <div className="space-y-6 p-6">
        <Button asChild variant="ghost" size="sm" className="-ml-2">
          <Link to="/reports">
            <ArrowLeft className="mr-1.5 h-4 w-4" aria-hidden="true" />
            Back to Reports
          </Link>
        </Button>

        <div>
          <h1 className="text-2xl font-semibold text-foreground">Accountant Pack</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Everything an accountant asks for at period end, assembled for a period you choose.
            Every figure is the one the report it came from already produced.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="pack-start">From</Label>
            <Input
              id="pack-start"
              type="date"
              value={startDate}
              onChange={(event) => setStartDate(event.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pack-end">To</Label>
            <Input
              id="pack-end"
              type="date"
              value={endDate}
              onChange={(event) => setEndDate(event.target.value)}
            />
          </div>
        </div>

        <QueryBoundary
          isLoading={isLoading}
          isError={isError}
          error={error}
          loadingFallback={<PackSkeleton />}
        >
          {pack && (
            <div className="space-y-6">
              <CompletenessNote pack={pack} />

              <div className="flex flex-wrap items-center gap-2">
                <Button onClick={downloadWholePack}>
                  <Download className="mr-1.5 h-4 w-4" aria-hidden="true" />
                  Download the whole pack
                </Button>
                <span className="text-sm text-muted-foreground">
                  One file, with every document in it. Each document can also be saved on its own
                  from the table below.
                </span>
              </div>

              <ManifestTable pack={pack} onDownload={downloadDocument} />

              {pack.manifest.tieOuts.length > 0 && (
                <section className="space-y-2">
                  <h2 className="text-base font-semibold text-foreground">
                    What the statements assert about each other
                  </h2>
                  <ul className="space-y-1 text-sm text-muted-foreground">
                    {pack.manifest.tieOuts.map((tieOut) => (
                      <li key={tieOut.label} className="flex items-start gap-2">
                        {tieOut.agrees ? (
                          <CheckCircle2
                            className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600"
                            aria-hidden="true"
                          />
                        ) : (
                          <AlertTriangle
                            className="mt-0.5 h-4 w-4 shrink-0 text-destructive"
                            aria-hidden="true"
                          />
                        )}
                        <span>
                          <strong className="text-foreground">{tieOut.label}: </strong>
                          {tieOut.verdict}
                        </span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}

              <p className="border-t border-border pt-4 text-xs text-muted-foreground">
                {pack.manifest.basisNote}
              </p>
            </div>
          )}
        </QueryBoundary>

        <section className="space-y-3 rounded-lg border border-border bg-card p-4">
          <div className="flex items-start gap-3">
            <Database
              className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground"
              aria-hidden="true"
            />
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-foreground">Take all your data</h2>
              <p className="text-sm text-muted-foreground">
                Every record this system holds, as one file in an open format that documents itself
                — so it can be read by software that has never heard of this one. Nothing financial
                is held back. Your password and second-factor secret are not included, and the file
                says so by name.
              </p>
            </div>
          </div>
          <Button
            variant="outline"
            size="sm"
            onClick={downloadData}
            disabled={dataExport.isFetching}
          >
            <Download className="mr-1.5 h-4 w-4" aria-hidden="true" />
            {dataExport.isFetching ? 'Preparing…' : 'Download all my data'}
          </Button>
          {dataExport.isError && (
            <p role="alert" className="text-sm text-destructive-foreground">
              That did not work. Nothing was downloaded — try again.
            </p>
          )}
        </section>
      </div>
    </StatementModeProvider>
  );
}

/**
 * The pack's own account of its completeness, in the backend's words.
 *
 * A pack with a deliberate absence is COMPLETE — absence is a decision
 * about this build, and reporting it as incomplete would cry wolf on every
 * single download. A pack with a failed member is not, and that is an
 * alert.
 */
function CompletenessNote({ pack }: { pack: AccountantPackDto }) {
  const { complete, completenessStatement } = pack.manifest;
  const Icon = complete ? CheckCircle2 : AlertTriangle;
  return (
    <div
      role={complete ? undefined : 'alert'}
      className={`flex gap-3 rounded-lg border p-4 text-sm ${
        complete
          ? 'border-border bg-card text-muted-foreground'
          : 'border-destructive bg-destructive-surface text-destructive-foreground'
      }`}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="space-y-1">
        {/* D6/C-02: the state is a word as well as a colour and an icon. */}
        <p className="font-medium text-foreground">
          {complete ? 'This pack is complete' : 'This pack is incomplete'}
        </p>
        <p>{completenessStatement}</p>
      </div>
    </div>
  );
}

const STATUS_VARIANT: Record<PackMemberDto['status'], 'success' | 'secondary' | 'destructive'> = {
  INCLUDED: 'success',
  ABSENT: 'secondary',
  UNAVAILABLE: 'destructive',
};

const STATUS_LABEL: Record<PackMemberDto['status'], string> = {
  INCLUDED: 'In the pack',
  ABSENT: 'Not in this build',
  UNAVAILABLE: 'Could not be produced',
};

function ManifestTable({
  pack,
  onDownload,
}: {
  pack: AccountantPackDto;
  onDownload: (id: string) => void;
}) {
  return (
    <Table
      caption="What is in this pack, and what is not"
      summary={
        'One row per document. A row marked "Not in this build" is a deliberate omission with ' +
        'the reason beside it — the engine behind it does not exist yet, and an empty document ' +
        'would say there is nothing to report rather than that nothing can yet be reported. A ' +
        'row marked "Could not be produced" is a fault, not a limitation.'
      }
      stickyHeader
      containerClassName="rounded-md border border-border"
      className="min-w-[720px]"
    >
      <TableHeader>
        <TableRow>
          <TableHead>Document</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Covers</TableHead>
          <TableHead numeric>Rows</TableHead>
          <TableHead>Notes</TableHead>
          <TableHead>
            <span className="sr-only">Download</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {pack.manifest.members.map((member) => (
          <TableRow key={member.id}>
            <TableCell className="font-medium text-foreground">{member.title}</TableCell>
            <TableCell>
              <Badge variant={STATUS_VARIANT[member.status]}>{STATUS_LABEL[member.status]}</Badge>
            </TableCell>
            <TableCell className="whitespace-nowrap">{member.coverage ?? '—'}</TableCell>
            <TableCell numeric>{member.rowCount ?? '—'}</TableCell>
            <TableCell className="max-w-[28rem] text-sm text-muted-foreground">
              {/* A-05: the reason is rendered, never hidden in a tooltip
                  only a mouse can reach. */}
              {member.reason && <p>{member.reason}</p>}
              {member.caveats.map((caveat) => (
                <p key={caveat} className="mt-1">
                  {caveat}
                </p>
              ))}
            </TableCell>
            <TableCell>
              {member.status === 'INCLUDED' && (
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => onDownload(member.id)}
                  aria-label={`Download ${member.title}`}
                >
                  <FileText className="mr-1.5 h-4 w-4" aria-hidden="true" />
                  Save
                </Button>
              )}
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
