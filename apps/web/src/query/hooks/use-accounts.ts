import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AccountType } from '@nfos/shared';
import { accountsApi } from '@/api';
import type { CreateAccountInput, UpdateAccountInput } from '@/api/endpoints/accounts.js';
import { queryKeys } from '../keys.js';

/**
 * The next-free-code key, spelled here rather than in `queryKeys`.
 *
 * `query/keys.ts` is the single place a domain's cache keys live and this
 * entry belongs in it — it is queued in the shared-file batch (see the UI-B
 * handoff note) rather than added inline, because five UI workstreams are
 * editing that file at once. The literal keeps the `'accounts'` prefix, so
 * the invalidation below reaches it exactly as it will once it moves.
 */
const nextCodeKey = (type?: string) => ['accounts', 'next-code', { type }] as const;

export function useAccounts(type?: AccountType) {
  return useQuery({
    queryKey: queryKeys.accounts.list(type),
    queryFn: () => accountsApi.listAccounts(type),
  });
}

export function useAccount(code: string | undefined) {
  return useQuery({
    queryKey: queryKeys.accounts.detail(code ?? ''),
    queryFn: () => accountsApi.getAccountByCode(code!),
    enabled: Boolean(code),
  });
}

/**
 * The next free code for a type, from the server (FR-10).
 *
 * `enabled` rather than an eager fetch: the suggestion is only wanted while
 * the "add an account" form is open and a type has been chosen, and asking
 * for it earlier would spend a suggestion the user never sees.
 *
 * Nothing is cached. A suggestion is a snapshot of which codes are taken,
 * and a stale one served after somebody else added an account would hand
 * the user a code the very next request rejects as already in use.
 */
export function useNextAccountCode(type: AccountType | '' | undefined) {
  return useQuery({
    queryKey: nextCodeKey(type || undefined),
    queryFn: () => accountsApi.suggestNextAccountCode(type as AccountType),
    enabled: Boolean(type),
    staleTime: 0,
  });
}

/**
 * Every account write invalidates the whole `accounts` tree: a create moves
 * what the next free code is, an edit can change the code the detail query
 * is keyed by, and a parent or companion change alters a row this mutation
 * never named.
 */
function useAccountMutation<TArgs, TResult>(mutationFn: (args: TArgs) => Promise<TResult>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['accounts'] });
    },
  });
}

export function useCreateAccount() {
  // Wrapped rather than passed by reference: TanStack hands a mutation
  // context object as a second argument, and an SDK function that took one
  // would silently receive it.
  return useAccountMutation((input: CreateAccountInput) => accountsApi.createAccount(input));
}

export function useUpdateAccount() {
  return useAccountMutation(({ id, input }: { id: string; input: UpdateAccountInput }) =>
    accountsApi.updateAccount(id, input),
  );
}

/**
 * Archiving is NOT optimistic, unlike a money location.
 *
 * The backend refuses this three ways — a role the engine posts to, a
 * non-zero balance (and the refusal states the balance), an account that
 * still has active subaccounts — and two of the three are facts the client
 * does not hold. An optimistic strike-through would show the account
 * retired for as long as the round trip takes and then put it back, which
 * on the screen that defines what the books are made of is a lie the reader
 * has no reason to doubt.
 */
export function useArchiveAccount() {
  return useAccountMutation((id: string) => accountsApi.archiveAccount(id));
}

export function useUnarchiveAccount() {
  return useAccountMutation((id: string) => accountsApi.unarchiveAccount(id));
}
