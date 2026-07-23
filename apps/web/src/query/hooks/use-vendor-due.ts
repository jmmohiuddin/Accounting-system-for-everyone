import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateBillInputDto,
  CreateVendorInputDto,
  RecordPaymentInputDto,
  UpdateVendorInputDto,
} from '@nfos/shared';
import { vendorDueApi } from '@/api';
import { queryKeys } from '../keys.js';

/** Vendor Due (Architecture §14.2, founder decisions 2026-07-23). */

export function useVendors(includeArchived?: boolean) {
  return useQuery({
    queryKey: queryKeys.vendorDue.vendors(includeArchived),
    queryFn: () => vendorDueApi.listVendors(includeArchived),
  });
}

export function useVendor(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.vendorDue.vendor(id ?? ''),
    queryFn: () => vendorDueApi.getVendor(id!),
    enabled: Boolean(id),
  });
}

export function useCreateVendor() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateVendorInputDto) => vendorDueApi.createVendor(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['vendor-due', 'vendors'] });
    },
  });
}

export function useUpdateVendor() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateVendorInputDto }) =>
      vendorDueApi.updateVendor(id, input),
    onSuccess: (vendor) => {
      void queryClient.invalidateQueries({ queryKey: ['vendor-due', 'vendors'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.vendorDue.vendor(vendor.id) });
    },
  });
}

export function useArchiveVendor() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => vendorDueApi.archiveVendor(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['vendor-due'] });
    },
  });
}

export function useBills(filter: { vendorId?: string; includeArchived?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.vendorDue.bills(filter),
    queryFn: () => vendorDueApi.listBills(filter),
  });
}

export function useBill(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.vendorDue.bill(id ?? ''),
    queryFn: () => vendorDueApi.getBill(id!),
    enabled: Boolean(id),
  });
}

export function useCreateBill() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateBillInputDto) => vendorDueApi.createBill(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['vendor-due'] });
    },
  });
}

export function useArchiveBill() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => vendorDueApi.archiveBill(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['vendor-due'] });
    },
  });
}

export function useRecordPayment(billId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: RecordPaymentInputDto) => vendorDueApi.recordPayment(billId, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.vendorDue.bill(billId) });
      void queryClient.invalidateQueries({ queryKey: ['vendor-due', 'bills'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.vendorDue.report() });
      // A payment posts a real journal entry — Dashboard/Timeline also
      // need to refresh, same as any other posting (money-account
      // balances, the Money Snapshot widget, Company Timeline).
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['timeline'] });
    },
  });
}

export function useVendorDueReport() {
  return useQuery({
    queryKey: queryKeys.vendorDue.report(),
    queryFn: () => vendorDueApi.getVendorDueReport(),
  });
}
