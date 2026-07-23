import type {
  BillDto,
  BillWithDetailsDto,
  CreateBillInputDto,
  CreateVendorInputDto,
  PaymentDto,
  RecordPaymentInputDto,
  UpdateVendorInputDto,
  VendorDto,
  VendorDueReportDto,
} from '@nfos/shared';
import { request } from '../http.js';

/** Vendor Due (Architecture §14.2, founder decisions 2026-07-23). */

export function createVendor(input: CreateVendorInputDto): Promise<VendorDto> {
  return request<VendorDto>('/vendors', { method: 'POST', body: input });
}

export function listVendors(includeArchived?: boolean): Promise<VendorDto[]> {
  return request<VendorDto[]>('/vendors', { query: { includeArchived } });
}

export function getVendor(id: string): Promise<VendorDto> {
  return request<VendorDto>(`/vendors/${id}`);
}

export function updateVendor(id: string, input: UpdateVendorInputDto): Promise<VendorDto> {
  return request<VendorDto>(`/vendors/${id}`, { method: 'PATCH', body: input });
}

export function archiveVendor(id: string): Promise<void> {
  return request<void>(`/vendors/${id}/archive`, { method: 'POST' });
}

export function createBill(input: CreateBillInputDto): Promise<BillWithDetailsDto> {
  return request<BillWithDetailsDto>('/bills', { method: 'POST', body: input });
}

export function listBills(
  filter: { vendorId?: string; includeArchived?: boolean } = {},
): Promise<BillDto[]> {
  return request<BillDto[]>('/bills', { query: filter });
}

export function getBill(id: string): Promise<BillWithDetailsDto> {
  return request<BillWithDetailsDto>(`/bills/${id}`);
}

export function archiveBill(id: string): Promise<void> {
  return request<void>(`/bills/${id}/archive`, { method: 'POST' });
}

export function recordPayment(billId: string, input: RecordPaymentInputDto): Promise<PaymentDto> {
  return request<PaymentDto>(`/bills/${billId}/payments`, { method: 'POST', body: input });
}

export function getVendorDueReport(): Promise<VendorDueReportDto> {
  return request<VendorDueReportDto>('/vendor-due');
}
