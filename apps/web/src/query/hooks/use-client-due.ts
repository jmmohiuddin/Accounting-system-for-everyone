import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  CreateClientInputDto,
  CreateInvoiceInputDto,
  RecordReceiptInputDto,
  UpdateClientInputDto,
} from '@nfos/shared';
import { clientDueApi } from '@/api';
import { queryKeys } from '../keys.js';

/** Client Due (Architecture §14.1, founder decisions 2026-07-23). */

export function useClients(includeArchived?: boolean) {
  return useQuery({
    queryKey: queryKeys.clientDue.clients(includeArchived),
    queryFn: () => clientDueApi.listClients(includeArchived),
  });
}

export function useClient(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.clientDue.client(id ?? ''),
    queryFn: () => clientDueApi.getClient(id!),
    enabled: Boolean(id),
  });
}

export function useCreateClient() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateClientInputDto) => clientDueApi.createClient(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['client-due', 'clients'] });
    },
  });
}

export function useUpdateClient() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateClientInputDto }) =>
      clientDueApi.updateClient(id, input),
    onSuccess: (client) => {
      void queryClient.invalidateQueries({ queryKey: ['client-due', 'clients'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.clientDue.client(client.id) });
    },
  });
}

export function useArchiveClient() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => clientDueApi.archiveClient(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['client-due'] });
    },
  });
}

export function useInvoices(filter: { clientId?: string; includeArchived?: boolean } = {}) {
  return useQuery({
    queryKey: queryKeys.clientDue.invoices(filter),
    queryFn: () => clientDueApi.listInvoices(filter),
  });
}

export function useInvoice(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.clientDue.invoice(id ?? ''),
    queryFn: () => clientDueApi.getInvoice(id!),
    enabled: Boolean(id),
  });
}

export function useCreateInvoice() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateInvoiceInputDto) => clientDueApi.createInvoice(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['client-due'] });
    },
  });
}

export function useArchiveInvoice() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => clientDueApi.archiveInvoice(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['client-due'] });
    },
  });
}

export function useRecordReceipt(invoiceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: RecordReceiptInputDto) => clientDueApi.recordReceipt(invoiceId, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.clientDue.invoice(invoiceId) });
      void queryClient.invalidateQueries({ queryKey: ['client-due', 'invoices'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.clientDue.report() });
      // A receipt posts a real journal entry — Dashboard/Timeline also
      // need to refresh, same as any other posting (money-account
      // balances, the Money Snapshot widget, Company Timeline).
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['timeline'] });
    },
  });
}

export function useClientDueReport() {
  return useQuery({
    queryKey: queryKeys.clientDue.report(),
    queryFn: () => clientDueApi.getClientDueReport(),
  });
}
