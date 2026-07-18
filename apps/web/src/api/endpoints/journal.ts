import type {
  JournalEntryDto,
  JournalEntryType,
  PaginatedResponseDto,
  ReversalResultDto,
} from '@nfos/shared';
import { request } from '../http.js';
import type { CursorPaginationParams } from '../pagination.js';

/**
 * Every posting-action body below omits `createdByFounderId` on purpose —
 * the backend takes the acting founder from the authenticated token, never
 * from the request body (Architecture BR-03 "who did it": a founder cannot
 * post as the other founder by editing a request). These input types
 * mirror the backend's own route-level Zod schemas exactly
 * (apps/api/src/routes/journal.ts).
 */

export interface JournalListFilters extends CursorPaginationParams {
  entryType?: JournalEntryType;
  founderId?: string;
  accountId?: string;
  moneyAccountId?: string;
  dateFrom?: string;
  dateTo?: string;
  /** Lets this interface satisfy `request()`'s query-param constraint
   * without loosening it — every field above is already one of these
   * value types. */
  [key: string]: string | number | boolean | undefined;
}

export function listJournalEntries(
  filters: JournalListFilters = {},
): Promise<PaginatedResponseDto<JournalEntryDto>> {
  return request<PaginatedResponseDto<JournalEntryDto>>('/journal', { query: filters });
}

export function getJournalEntry(id: string): Promise<JournalEntryDto> {
  return request<JournalEntryDto>(`/journal/${id}`);
}

export function getJournalEntryByReference(referenceNumber: string): Promise<JournalEntryDto> {
  return request<JournalEntryDto>(`/journal/by-reference/${referenceNumber}`);
}

export interface RecordExpenseInput {
  categoryAccountCode: string;
  amount: string;
  moneyAccountId: string;
  entryDate?: string;
  description?: string;
}
export function recordExpense(input: RecordExpenseInput): Promise<JournalEntryDto> {
  return request<JournalEntryDto>('/journal/expense', { method: 'POST', body: input });
}

export interface RecordIncomeInput {
  revenueAccountCode: string;
  amount: string;
  moneyAccountId: string;
  entryDate?: string;
  description?: string;
}
export function recordIncome(input: RecordIncomeInput): Promise<JournalEntryDto> {
  return request<JournalEntryDto>('/journal/income', { method: 'POST', body: input });
}

export interface RecordTransferInput {
  fromMoneyAccountId: string;
  toMoneyAccountId: string;
  amount: string;
  entryDate?: string;
}
export function recordTransfer(input: RecordTransferInput): Promise<JournalEntryDto> {
  return request<JournalEntryDto>('/journal/transfer', { method: 'POST', body: input });
}

export interface RecordAssetConversionInput {
  amount: string;
  moneyAccountId: string;
  entryDate?: string;
  description: string;
}
export function recordAssetConversion(input: RecordAssetConversionInput): Promise<JournalEntryDto> {
  return request<JournalEntryDto>('/journal/asset-conversion', { method: 'POST', body: input });
}

export interface FounderEquityActionInput {
  founderId: string;
  amount: string;
  moneyAccountId: string;
  entryDate?: string;
}
export function investCapital(input: FounderEquityActionInput): Promise<JournalEntryDto> {
  return request<JournalEntryDto>('/journal/capital-investment', {
    method: 'POST',
    body: input,
  });
}
export function returnCapital(input: FounderEquityActionInput): Promise<JournalEntryDto> {
  return request<JournalEntryDto>('/journal/capital-return', { method: 'POST', body: input });
}
export function withdrawProfit(input: FounderEquityActionInput): Promise<JournalEntryDto> {
  return request<JournalEntryDto>('/journal/profit-withdrawal', {
    method: 'POST',
    body: input,
  });
}

export interface RecordSubscriptionPaymentInput {
  subscriptionName: string;
  categoryAccountCode?: string;
  amount: string;
  moneyAccountId: string;
  entryDate?: string;
}
export function recordSubscriptionPayment(
  input: RecordSubscriptionPaymentInput,
): Promise<JournalEntryDto> {
  return request<JournalEntryDto>('/journal/subscription-payment', {
    method: 'POST',
    body: input,
  });
}

export interface RecordVendorPaymentInput {
  vendorName: string;
  categoryAccountCode: string;
  amount: string;
  moneyAccountId: string;
  entryDate?: string;
}
export function recordVendorPayment(input: RecordVendorPaymentInput): Promise<JournalEntryDto> {
  return request<JournalEntryDto>('/journal/vendor-payment', { method: 'POST', body: input });
}

export interface RecordClientPaymentInput {
  clientName: string;
  revenueAccountCode: string;
  amount: string;
  moneyAccountId: string;
  entryDate?: string;
}
export function recordClientPayment(input: RecordClientPaymentInput): Promise<JournalEntryDto> {
  return request<JournalEntryDto>('/journal/client-payment', { method: 'POST', body: input });
}

export function reverseJournalEntry(id: string, reason?: string): Promise<ReversalResultDto> {
  return request<ReversalResultDto>(`/journal/${id}/reverse`, {
    method: 'POST',
    body: reason ? { reason } : undefined,
  });
}
