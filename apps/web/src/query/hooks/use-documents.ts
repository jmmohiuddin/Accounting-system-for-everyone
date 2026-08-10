import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { documentsApi } from '@/api';
import type { DocumentListFilter, UploadDocumentInput } from '@/api/endpoints/documents.js';
import { queryKeys } from '../keys.js';

/** Documents Vault (Architecture §23, founder decision 2026-08-10). Never
 * posts to the ledger, so unlike Office Expenses/Deals a mutation here
 * never needs to invalidate 'dashboard' or 'timeline'. */

export function useDocuments(filter: DocumentListFilter) {
  return useQuery({
    queryKey: queryKeys.documents.list(filter),
    queryFn: () => documentsApi.listDocuments(filter),
  });
}

export function useUploadDocument() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: UploadDocumentInput) => documentsApi.uploadDocument(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['documents'] });
    },
  });
}

export function useArchiveDocument() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => documentsApi.archiveDocument(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['documents'] });
    },
  });
}
