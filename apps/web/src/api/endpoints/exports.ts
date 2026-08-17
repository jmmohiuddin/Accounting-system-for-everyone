import type { AccountantPackDto, DataExportDto } from '@nfos/shared';
import { request } from '../http.js';

/**
 * The two exports (FR-203, FR-204).
 *
 * Both return the ASSEMBLED export, not a file. The pack arrives as a
 * manifest plus one `{ headers, rows }` table per document, which is where
 * the server's work ends and the client's begins: writing those tables out
 * uses the same `toCsv`/`downloadCsv` every other export in this app uses,
 * so there is exactly one CSV-escaping implementation in the product.
 */

export interface AccountantPackParams {
  startDate: string;
  endDate: string;
}

export function getAccountantPack(params: AccountantPackParams): Promise<AccountantPackDto> {
  return request<AccountantPackDto>('/exports/accountant-pack', { query: { ...params } });
}

/**
 * FR-204. Deliberately has no parameters: a partial data export is not a
 * data export, and the one question this endpoint answers is "give me
 * everything".
 */
export function getDataExport(): Promise<DataExportDto> {
  return request<DataExportDto>('/exports/data');
}
