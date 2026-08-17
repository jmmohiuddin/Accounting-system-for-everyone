import type { ExportedData } from '../../lib/backup.js';

/**
 * ══════════════════════════════════════════════════════════════════════
 *  Export Service — the Accountant Pack (FR-203) and the full data
 *  export (FR-204).
 * ══════════════════════════════════════════════════════════════════════
 *
 * ── The one rule this whole module is built around ─────────────────────
 *
 * **It computes nothing.** Every figure in every pack document is a string
 * a report service already produced; this module chooses which reports go
 * in, projects their objects into rows, and writes an honest account of
 * what it did. It never adds a column, never nets two figures, never
 * derives a total. A total that appeared here would be a second
 * implementation of a number that already has exactly one owner, and the
 * two would eventually disagree on the one period where it mattered.
 *
 * Where a pack member needs a figure no service returns, that is an API
 * gap to report — the fix is in the service that owns the figure, never in
 * an exporter.
 *
 * ── Why the pack stops at rows rather than at bytes ────────────────────
 *
 * A `PackDocument` is `{ filename, headers, rows }`, not a serialized CSV
 * string and not a PDF. That is the assembled form, and it is where the
 * work that belongs to the server ends:
 *
 *   - a browser writes each document out with the CSV writer it already
 *     has, so there is ONE escaping implementation in the product;
 *   - an archive step, when one is justified, writes each document into a
 *     zip under its own `filename` with no change here;
 *   - a PDF renderer, when one is justified, lays the same headers and
 *     rows out as a table with no change here.
 *
 * Stopping at bytes would have committed the pack to one of those three
 * before anyone chose which.
 */

export type PackMemberStatus = 'INCLUDED' | 'ABSENT' | 'UNAVAILABLE';

/** A table, before it is a file. */
export interface PackDocument {
  id: string;
  title: string;
  filename: string;
  coverage: string;
  headers: string[];
  rows: string[][];
}

export interface PackMember {
  id: string;
  title: string;
  status: PackMemberStatus;
  filename: string | null;
  rowCount: number | null;
  coverage: string | null;
  reason: string | null;
  caveats: string[];
}

export interface PackTieOut {
  label: string;
  agrees: boolean;
  verdict: string;
}

export interface AccountantPackManifest {
  packVersion: number;
  generatedAt: Date;
  periodStart: Date;
  periodEnd: Date;
  basis: string;
  basisNote: string;
  members: PackMember[];
  tieOuts: PackTieOut[];
  complete: boolean;
  completenessStatement: string;
}

export interface AccountantPack {
  manifest: AccountantPackManifest;
  documents: PackDocument[];
}

export interface AccountantPackInput {
  startDate: Date;
  endDate: Date;
}

export interface DataExportFormat {
  name: string;
  version: number;
  description: string;
  valueEncoding: string;
  tableOrder: string[];
  tableOrderNote: string;
  excludedTables: Record<string, string>;
  redactedColumns: Record<string, string>;
  redactionNote: string;
}

export interface DataExport {
  format: DataExportFormat;
  generatedAt: Date;
  rowCounts: Record<string, number>;
  tables: ExportedData;
}

export interface ExportService {
  getAccountantPack(input: AccountantPackInput): Promise<AccountantPack>;
  getDataExport(): Promise<DataExport>;
}
