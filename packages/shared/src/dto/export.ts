import type { IsoDateString } from '../common.js';

// ─────────────────────────────────────────────────────────────────────────
// The Accountant Pack (FR-203) and the full data export (FR-204)
//
// Two exports with one thing in common: neither is allowed to compute
// anything. Every figure in a pack document is a string a report service
// already produced (A6); every row in the data export is a database row
// serialized without interpretation. An exporter that added up a column
// would be a second, unowned implementation of a figure that already has
// exactly one owner.
// ─────────────────────────────────────────────────────────────────────────

/**
 * One document in a pack — a CSV table before it is a file.
 *
 * `headers` + `rows` rather than a serialized string, deliberately. The
 * pack is assembled server-side and this is the assembled form: a client
 * writes it out with whatever CSV writer it already has, a future archive
 * step writes each one into a zip under `filename`, and a future PDF
 * renderer lays the same rows out as a table. None of those needs the pack
 * to be re-assembled, which is the whole point of stopping here.
 */
export interface PackDocumentDto {
  /** Stable machine id — `trial-balance-adjusted`, `general-ledger`. */
  id: string;
  title: string;
  /** The name this document takes as a file, inside an archive or on its own. */
  filename: string;
  /** What the document covers, in words: a period, or a single date. */
  coverage: string;
  headers: string[];
  rows: string[][];
}

export type PackMemberStatusDto = 'INCLUDED' | 'ABSENT' | 'UNAVAILABLE';

/**
 * One line of the pack's account of itself.
 *
 * FR-203's clause — *"the pack never claims to contain a schedule for an
 * engine that does not yet exist"* — is only keepable if the pack SAYS what
 * it does not contain. A pack that quietly ships eight of nine documents
 * reads, to the accountant opening it, exactly like a business with nothing
 * in the ninth.
 *
 * So every member of the MVP tier appears here with one of three statuses:
 *
 *   INCLUDED    — the document is in `documents`.
 *   ABSENT      — deliberately not in this build, with the reason. This is
 *                 the depreciation/inventory/cash-flow case: the engine
 *                 does not exist, so there is no schedule to ship and
 *                 shipping an empty one would assert there is nothing to
 *                 report.
 *   UNAVAILABLE — the report that produces it FAILED while this pack was
 *                 being assembled, with the failure quoted. Distinct from
 *                 ABSENT because the two mean opposite things: absent is a
 *                 decision, unavailable is a fault.
 */
export interface PackMemberDto {
  id: string;
  title: string;
  status: PackMemberStatusDto;
  /** Set when INCLUDED. */
  filename: string | null;
  /** Set when INCLUDED — data rows, excluding the header row. */
  rowCount: number | null;
  /** Set when INCLUDED: what this document covers, in words. */
  coverage: string | null;
  /** Set when ABSENT or UNAVAILABLE: why, in plain language. */
  reason: string | null;
  /** Things true of this document that a reader would otherwise assume
   * wrongly — e.g. that an aging report is dated at the period end when it
   * is in fact dated now. Never empty just to look tidy. */
  caveats: string[];
}

/** One cross-statement assertion carried into the pack from the statements
 * that made it, so an accountant can see the three tie out without
 * re-adding them. Never recomputed here. */
export interface PackTieOutDto {
  label: string;
  agrees: boolean;
  verdict: string;
}

export interface AccountantPackManifestDto {
  packVersion: number;
  generatedAt: IsoDateString;
  periodStart: IsoDateString;
  periodEnd: IsoDateString;
  basis: string;
  basisNote: string;
  members: PackMemberDto[];
  tieOuts: PackTieOutDto[];
  /** True only when every member of the MVP tier is INCLUDED or ABSENT —
   * i.e. nothing failed. False the moment one member is UNAVAILABLE. */
  complete: boolean;
  /** The sentence the pack says about its own completeness, so a reader who
   * opens only the manifest still learns what is and is not here. */
  completenessStatement: string;
}

export interface AccountantPackDto {
  manifest: AccountantPackManifestDto;
  /** The manifest is itself the first document, so a single-file export
   * still carries the account the pack gives of itself. */
  documents: PackDocumentDto[];
}

// ─────────────────────────────────────────────────────────────────────────
// FR-204 — the full data export
// ─────────────────────────────────────────────────────────────────────────

/**
 * The format, documented IN the payload rather than in a comment somewhere
 * in the server.
 *
 * FR-204 asks for a documented open format. A format documented only in the
 * code that writes it is documented for whoever has the code, which is
 * exactly not the person a data export exists for — the point of an export
 * is that it outlives this application.
 */
export interface DataExportFormatDto {
  name: string;
  version: number;
  description: string;
  /** How a value that JSON cannot hold losslessly is written down. */
  valueEncoding: string;
  /** The table order, and why it is that order. */
  tableOrder: string[];
  tableOrderNote: string;
  /** Tables left out entirely, each with the reason. */
  excludedTables: Record<string, string>;
  /** Columns blanked within an included table, each with the reason. */
  redactedColumns: Record<string, string>;
  redactionNote: string;
}

export interface DataExportDto {
  format: DataExportFormatDto;
  generatedAt: IsoDateString;
  /** Row count per table, so a reader can tell an empty table from a
   * dropped one without counting the array themselves. */
  rowCounts: Record<string, number>;
  tables: Record<string, Record<string, unknown>[]>;
}
