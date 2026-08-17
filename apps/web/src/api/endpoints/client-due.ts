import type {
  ClientActivityItemDto,
  ClientDto,
  ClientDueReportDto,
  CreateClientInputDto,
  CreateInvoiceInputDto,
  InvoiceDto,
  CreateInvoiceResultDto,
  InvoiceWithDetailsDto,
  ReceiptDto,
  RecordReceiptInputDto,
  UpdateClientInputDto,
} from '@nfos/shared';
import { request } from '../http.js';

/** Client Due (Architecture §14.1, founder decisions 2026-07-23). */

export function createClient(input: CreateClientInputDto): Promise<ClientDto> {
  return request<ClientDto>('/clients', { method: 'POST', body: input });
}

export function listClients(includeArchived?: boolean): Promise<ClientDto[]> {
  return request<ClientDto[]>('/clients', { query: { includeArchived } });
}

export function getClient(id: string): Promise<ClientDto> {
  return request<ClientDto>(`/clients/${id}`);
}

export function updateClient(id: string, input: UpdateClientInputDto): Promise<ClientDto> {
  return request<ClientDto>(`/clients/${id}`, { method: 'PATCH', body: input });
}

export function archiveClient(id: string): Promise<void> {
  return request<void>(`/clients/${id}/archive`, { method: 'POST' });
}

/** Case-insensitive match against id/name/companyName/phone/email
 * (founder decision 2026-08-09) — not a general search endpoint. */
export function searchClients(q: string): Promise<ClientDto[]> {
  return request<ClientDto[]>('/clients/search', { query: { q } });
}

/** Live-derived Client History (founder decision 2026-08-09) — never a
 * second Timeline. */
export function getClientActivity(clientId: string): Promise<ClientActivityItemDto[]> {
  return request<ClientActivityItemDto[]>(`/clients/${clientId}/activity`);
}

/**
 * Returns an ENVELOPE, not the invoice (FR-70): `{ invoice, warnings }`,
 * with `warnings` always present and `[]` when there is nothing to say.
 *
 * The type here is a hand-written assertion over `request<T>()` — it is not
 * derived from the server, so it does NOT fail to compile on its own when
 * the API's response shape changes. Keeping it in step is manual, and it is
 * what makes every CALLER's mismatch a compile error. It went stale exactly
 * once, silently, which is how this note came to be written.
 */
export function createInvoice(input: CreateInvoiceInputDto): Promise<CreateInvoiceResultDto> {
  return request<CreateInvoiceResultDto>('/invoices', { method: 'POST', body: input });
}

export function listInvoices(
  filter: { clientId?: string; dealId?: string; includeArchived?: boolean } = {},
): Promise<InvoiceDto[]> {
  return request<InvoiceDto[]>('/invoices', { query: filter });
}

export function getInvoice(id: string): Promise<InvoiceWithDetailsDto> {
  return request<InvoiceWithDetailsDto>(`/invoices/${id}`);
}

export function archiveInvoice(id: string): Promise<void> {
  return request<void>(`/invoices/${id}/archive`, { method: 'POST' });
}

export function recordReceipt(
  invoiceId: string,
  input: RecordReceiptInputDto,
): Promise<ReceiptDto> {
  return request<ReceiptDto>(`/invoices/${invoiceId}/receipts`, { method: 'POST', body: input });
}

export function getClientDueReport(): Promise<ClientDueReportDto> {
  return request<ClientDueReportDto>('/client-due');
}
