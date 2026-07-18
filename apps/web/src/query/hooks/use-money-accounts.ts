import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { MoneyAccountDto, MoneyAccountType } from '@nfos/shared';
import { moneyAccountsApi } from '@/api';
import { queryKeys } from '../keys.js';

export function useMoneyAccounts(includeArchived = false) {
  return useQuery({
    queryKey: queryKeys.moneyAccounts.list(includeArchived),
    queryFn: () => moneyAccountsApi.listMoneyAccounts(includeArchived),
  });
}

export function useMoneyAccount(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.moneyAccounts.detail(id ?? ''),
    queryFn: () => moneyAccountsApi.getMoneyAccount(id!),
    enabled: Boolean(id),
  });
}

export function useCreateMoneyAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { type: MoneyAccountType; name: string }) =>
      moneyAccountsApi.createMoneyAccount(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['money-accounts'] });
    },
  });
}

export function useRenameMoneyAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) =>
      moneyAccountsApi.renameMoneyAccount(id, name),
    onSuccess: (_data, { id }) => {
      void queryClient.invalidateQueries({ queryKey: ['money-accounts'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.moneyAccounts.detail(id) });
    },
  });
}

/** Both `queryKeys.moneyAccounts.list(...)` and `.detail(id)` share the
 * `'money-accounts'` prefix, so a plain `{queryKey: ['money-accounts']}`
 * filter matches BOTH -- but only the list entries hold an array; the
 * detail entry holds a single `MoneyAccountDto`. Filtering on the cached
 * data's actual shape (not just the key prefix) is what keeps the two
 * from being confused for each other below. */
const isMoneyAccountListQuery = (query: {
  queryKey: readonly unknown[];
  state: { data: unknown };
}) => query.queryKey[0] === 'money-accounts' && Array.isArray(query.state.data);

/**
 * The platform's one worked optimistic-update example (Phase 1E spec:
 * "optimistic updates where appropriate"). Archiving is a good fit — it's
 * a single-field, reversible-in-the-UI change with a clear "undo" story if
 * the request fails: mark it archived immediately everywhere the account
 * appears (so the UI feels instant), and roll every list back to its exact
 * pre-mutation snapshot if the server rejects it. No financial figure is
 * ever computed optimistically — only this presentational flag.
 */
export function useArchiveMoneyAccount() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => moneyAccountsApi.archiveMoneyAccount(id),

    onMutate: async (id: string) => {
      await queryClient.cancelQueries({ queryKey: ['money-accounts'] });

      const previousLists = queryClient.getQueriesData<MoneyAccountDto[]>({
        predicate: isMoneyAccountListQuery,
      });
      const previousDetail = queryClient.getQueryData<MoneyAccountDto>(
        queryKeys.moneyAccounts.detail(id),
      );

      const archivedAt = new Date().toISOString();
      queryClient.setQueriesData<MoneyAccountDto[]>(
        { predicate: isMoneyAccountListQuery },
        (accounts) =>
          accounts?.map((account) => (account.id === id ? { ...account, archivedAt } : account)),
      );
      queryClient.setQueryData<MoneyAccountDto>(queryKeys.moneyAccounts.detail(id), (account) =>
        account ? { ...account, archivedAt } : account,
      );

      return { previousLists, previousDetail, id };
    },

    onError: (_error, id, context) => {
      if (!context) return;
      for (const [key, data] of context.previousLists) {
        queryClient.setQueryData(key, data);
      }
      if (context.previousDetail) {
        queryClient.setQueryData(queryKeys.moneyAccounts.detail(id), context.previousDetail);
      }
    },

    onSettled: (_data, _error, id) => {
      // Reconcile with the server's actual state either way — the
      // optimistic write above is a UX smoothing, never the last word.
      void queryClient.invalidateQueries({ queryKey: ['money-accounts'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.moneyAccounts.detail(id) });
    },
  });
}
