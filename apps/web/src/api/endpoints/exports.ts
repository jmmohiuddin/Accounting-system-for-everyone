import type { AccountantPackDto, DataExportDto } from '@nfos/shared';
import { ApiError } from '../errors.js';
import { buildQueryString, getAuthHooks, request } from '../http.js';

/**
 * The two exports (FR-203, FR-204).
 *
 * `getAccountantPack` returns the ASSEMBLED pack, not a file — a manifest
 * plus one `{ headers, rows }` table per document. That is what the screen
 * renders, and what it writes when the founder saves a SINGLE document,
 * using the same `toCsv`/`downloadCsv` every other export in this app uses.
 *
 * The WHOLE pack is a different job and is not done here at all: see
 * `downloadAccountantPackArchive` below.
 */

export interface AccountantPackParams {
  startDate: string;
  endDate: string;
}

export function getAccountantPack(params: AccountantPackParams): Promise<AccountantPackDto> {
  return request<AccountantPackDto>('/exports/accountant-pack', { query: { ...params } });
}

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/api/v1';

/**
 * The whole pack as one zip — FR-203's "one download".
 *
 * ── Why the server writes this file and not this module ────────────────
 *
 * Ten separate `downloadCsv` calls is not one download, and a browser
 * asked to write ten files in a row prompts or blocks on the third. The
 * server already holds every document under a filename it chose, so it
 * writes the archive and streams it; this function's whole job is to
 * attach the Bearer header a plain `<a href>` cannot carry and hand the
 * bytes to the browser — the same technique `downloadDocument` uses.
 *
 * `filename` is passed rather than read from `Content-Disposition`: the
 * caller names it from the PACK's own period, and the header is not
 * readable at all when the API is served from another origin. The server
 * sets the same name for anyone reaching the URL directly.
 */
export async function downloadAccountantPackArchive(
  params: AccountantPackParams,
  filename: string,
): Promise<void> {
  const headers = new Headers();
  const token = getAuthHooks()?.getAccessToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(
    `${BASE_URL}/exports/accountant-pack/archive${buildQueryString({ ...params })}`,
    { headers },
  );
  if (!response.ok) {
    // A failed archive comes back as the API's normal JSON error, not as a
    // zip — so the founder is told what went wrong instead of saving a
    // file that will not open.
    const body = await response.json().catch(() => ({
      error: { code: 'UNKNOWN_ERROR', message: response.statusText, requestId: '' },
    }));
    throw new ApiError(body, response.status);
  }

  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}

/**
 * FR-204. Deliberately has no parameters: a partial data export is not a
 * data export, and the one question this endpoint answers is "give me
 * everything".
 */
export function getDataExport(): Promise<DataExportDto> {
  return request<DataExportDto>('/exports/data');
}
