import type { AgingBucketDto, AgingBucketLabel, BillDto, InvoiceDto } from '@nfos/shared';
import { request } from '../http.js';

/**
 * AR and AP aging — FR-75 (Money owed to you, by how late it is) and
 * FR-83 (Money you owe, by how late it is).
 *
 * ── These endpoints do not exist on the API yet ─────────────────────────
 *
 * The bucket arithmetic does: `apps/api/src/services/due-tracking/
 * due-calculation.ts` computes CURRENT / 1-30 / 31-60 / 61-90 / 90+ from an
 * `asOf` that is injected rather than read from `new Date()`, and it is
 * tested. What is missing is a route that exposes it **per party**.
 *
 * `GET /client-due` returns company-wide `aging: AgingBucketDto[]` and a
 * per-client `totalDue`, but never a party x bucket grid and never an
 * `asOf`. The grid is the report. Building it in the browser out of the
 * invoice list `GET /client-due` already ships would mean the client
 * deciding which bucket each invoice falls in and summing the columns —
 * exactly what principle A6 forbids, and it would silently disagree with
 * the tested server implementation the moment either changed.
 *
 * So the shapes below are the contract the pages are written against, and
 * they are listed as an API gap rather than reimplemented here. Until the
 * routes land, `/reports/ar-aging` and `/reports/ap-aging` render their
 * error state, which is the honest rendering of "the server cannot answer
 * this yet" and is what the ar-aging-page tests assert.
 *
 * ── Why `asOf` is required rather than defaulted here ───────────────────
 *
 * Aging as of today and aging as of 30 September are different questions,
 * and a report that silently means "today" answers the wrong one without
 * saying so. The page always sends an explicit date and the response
 * always echoes one back, so the figure on screen can never be attributed
 * to a date nobody chose.
 *
 * Not yet exported from `src/api/index.ts` — that file is serialised
 * through the team lead. The line to add is in this task's report.
 */

/** One party's row of the grid. `buckets` always carries all five labels,
 * in the order `due-calculation.ts` lists them, so a column is never
 * missing and a missing column can never be read as a zero. */
export interface AgingReportRowDto {
  partyId: string;
  partyName: string;
  buckets: AgingBucketDto[];
  /** Documents behind each bucket, keyed by label — a count only; the
   * documents themselves come from the detail endpoint below. */
  counts: Record<AgingBucketLabel, number>;
  /** The row's own total, summed server-side. */
  total: string;
}

export interface AgingReportDto {
  /** The resolved as-of date, echoed back. Never absent: a bucket without
   * a date it was measured from is not a fact. */
  asOf: string;
  rows: AgingReportRowDto[];
  /** Column totals, all five labels, in the same order as a row's. */
  columnTotals: AgingBucketDto[];
  grandTotal: string;
  /** P-03: when the server computed this. */
  generatedAt: string;
}

export interface AgingDetailParams {
  asOf: string;
  partyId: string;
  bucket: AgingBucketLabel;
}

/** FR-75. `asOf` is YYYY-MM-DD. */
export function getArAging(asOf: string): Promise<AgingReportDto> {
  return request<AgingReportDto>('/reports/ar-aging', { query: { asOf } });
}

/** T-07: the invoices behind one party x bucket cell. An aging figure that
 * cannot be opened is an accusation without evidence. */
export function getArAgingDetail(params: AgingDetailParams): Promise<InvoiceDto[]> {
  return request<InvoiceDto[]>('/reports/ar-aging/detail', { query: { ...params } });
}

/** FR-83. */
export function getApAging(asOf: string): Promise<AgingReportDto> {
  return request<AgingReportDto>('/reports/ap-aging', { query: { asOf } });
}

/** The bills behind one supplier x bucket cell. */
export function getApAgingDetail(params: AgingDetailParams): Promise<BillDto[]> {
  return request<BillDto[]>('/reports/ap-aging/detail', { query: { ...params } });
}
