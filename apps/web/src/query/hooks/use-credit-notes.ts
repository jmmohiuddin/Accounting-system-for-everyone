import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  listCreditNotes,
  recordCreditNote,
  type RecordCreditNoteInputDto,
} from '@/api/endpoints/credit-notes.js';

/**
 * Credit notes — FR-74 and FR-77.
 *
 * Keyed under `['client-due', 'invoices', id, 'credit-notes']` so the
 * existing broad `['client-due']` invalidations already reach them, and so
 * issuing one refetches the invoice it was issued against: a credit note
 * changes that invoice's outstanding amount, and leaving the old figure on
 * screen beside the note that reduced it would be the page contradicting
 * itself.
 */
export const creditNoteKeys = {
  forInvoice: (invoiceId: string) => ['client-due', 'invoices', invoiceId, 'credit-notes'] as const,
};

export function useCreditNotes(invoiceId: string | undefined) {
  return useQuery({
    queryKey: creditNoteKeys.forInvoice(invoiceId ?? ''),
    queryFn: () => listCreditNotes(invoiceId!),
    enabled: Boolean(invoiceId),
  });
}

export function useRecordCreditNote(invoiceId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: RecordCreditNoteInputDto) => recordCreditNote(invoiceId, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: creditNoteKeys.forInvoice(invoiceId) });
      // The invoice's own outstanding amount, every list it appears in, and
      // the company report that sums them.
      void queryClient.invalidateQueries({ queryKey: ['client-due'] });
      // A credit note posts a real entry, so the same surfaces a receipt
      // refreshes need refreshing here too — except money, which does not
      // move: no money account balance changes, so the Money Snapshot is
      // covered by the dashboard invalidation and needs nothing of its own.
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['timeline'] });
    },
  });
}
