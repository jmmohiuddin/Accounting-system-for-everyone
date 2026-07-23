import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { UnknownClassificationDto } from '@nfos/shared';
import { reconciliationApi } from '@/api';
import type { ImportStatementParams } from '@/api/endpoints/reconciliation.js';
import { queryKeys } from '../keys.js';

export function useReconciliationsForMoneyAccount(moneyAccountId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.reconciliation.listForMoneyAccount(moneyAccountId ?? ''),
    queryFn: () => reconciliationApi.listForMoneyAccount(moneyAccountId!),
    enabled: Boolean(moneyAccountId),
  });
}

export function useReconciliationWorkspace(statementImportId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.reconciliation.workspace(statementImportId ?? ''),
    queryFn: () => reconciliationApi.getWorkspace(statementImportId!),
    enabled: Boolean(statementImportId),
  });
}

export function useReconciliationReport(statementImportId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.reconciliation.report(statementImportId ?? ''),
    queryFn: () => reconciliationApi.getReport(statementImportId!),
    enabled: Boolean(statementImportId),
  });
}

export function useImportStatement() {
  return useMutation({
    mutationFn: (params: ImportStatementParams) => reconciliationApi.importStatement(params),
  });
}

/** Every match-resolution mutation invalidates the same workspace query —
 * factored into one helper so the six mutations below stay uniform and
 * the invalidation key can never drift between them. */
function useWorkspaceMutation<TInput>(
  statementImportId: string | undefined,
  mutationFn: (input: TInput) => Promise<unknown>,
) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      if (statementImportId) {
        void queryClient.invalidateQueries({
          queryKey: queryKeys.reconciliation.workspace(statementImportId),
        });
      }
    },
  });
}

export function useConfirmAmbiguousMatch(statementImportId: string | undefined) {
  return useWorkspaceMutation(statementImportId, (matchId: string) =>
    reconciliationApi.confirmAmbiguousMatch(matchId),
  );
}

export function useResolveDuplicate(statementImportId: string | undefined) {
  return useWorkspaceMutation(statementImportId, (matchId: string) =>
    reconciliationApi.resolveDuplicate(matchId),
  );
}

export function useInvestigateAnomaly(statementImportId: string | undefined) {
  return useWorkspaceMutation(
    statementImportId,
    ({ matchId, notes }: { matchId: string; notes: string }) =>
      reconciliationApi.investigateAnomaly(matchId, notes),
  );
}

export function useAcceptCorrection(statementImportId: string | undefined) {
  return useWorkspaceMutation(statementImportId, (matchId: string) =>
    reconciliationApi.acceptCorrection(matchId),
  );
}

export function useClassifyUnknown(statementImportId: string | undefined) {
  return useWorkspaceMutation(
    statementImportId,
    ({ matchId, classification }: { matchId: string; classification: UnknownClassificationDto }) =>
      reconciliationApi.classifyUnknown(matchId, classification),
  );
}

export function useCompleteReconciliation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (statementImportId: string) =>
      reconciliationApi.completeReconciliation(statementImportId),
    onSuccess: (_report, statementImportId) => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.reconciliation.workspace(statementImportId),
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.reconciliation.report(statementImportId),
      });
    },
  });
}

export function useReopenReconciliation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (statementImportId: string) =>
      reconciliationApi.reopenReconciliation(statementImportId),
    onSuccess: (_result, statementImportId) => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.reconciliation.workspace(statementImportId),
      });
    },
  });
}
