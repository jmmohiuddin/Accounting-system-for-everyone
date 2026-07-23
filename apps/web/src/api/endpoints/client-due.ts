import type {
  ClientDto,
  ClientDueReportDto,
  CreateClientInputDto,
  CreateInvoiceInputDto,
  InvoiceDto,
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

export function createInvoice(input: CreateInvoiceInputDto): Promise<InvoiceWithDetailsDto> {
  return request<InvoiceWithDetailsDto>('/invoices', { method: 'POST', body: input });
}

export function listInvoices(
  filter: { clientId?: string; includeArchived?: boolean } = {},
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
