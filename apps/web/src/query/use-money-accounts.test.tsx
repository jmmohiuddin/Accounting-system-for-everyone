import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { MoneyAccountDto } from '@nfos/shared';
import {
  useArchiveMoneyAccount,
  useMoneyAccounts,
  useRenameMoneyAccount,
} from './hooks/use-money-accounts.js';

const { listMock, archiveMock, renameMock } = vi.hoisted(() => ({
  listMock: vi.fn(),
  archiveMock: vi.fn(),
  renameMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    moneyAccountsApi: {
      listMoneyAccounts: listMock,
      archiveMoneyAccount: archiveMock,
      renameMoneyAccount: renameMock,
    },
  };
});

function account(overrides: Partial<MoneyAccountDto> = {}): MoneyAccountDto {
  return {
    id: 'ma1',
    type: 'BANK',
    name: 'Main Bank',
    balance: '1000.00',
    archivedAt: null,
    ...overrides,
  };
}

function wrapper(queryClient: QueryClient) {
  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

describe('useMoneyAccounts', () => {
  it('fetches through the SDK and exposes loading -> success', async () => {
    listMock.mockResolvedValue([account()]);
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    const { result } = renderHook(() => useMoneyAccounts(), { wrapper: wrapper(queryClient) });

    expect(result.current.isLoading).toBe(true);
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual([account()]);
    expect(listMock).toHaveBeenCalledWith(false);
  });
});

describe('useArchiveMoneyAccount (optimistic update)', () => {
  it('marks the account archived in the cache immediately, before the network resolves', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queryClient.setQueryData(['money-accounts', { includeArchived: false }], [account()]);

    let resolveArchive!: () => void;
    archiveMock.mockReturnValueOnce(
      new Promise<void>((resolve) => {
        resolveArchive = resolve;
      }),
    );

    const { result } = renderHook(() => useArchiveMoneyAccount(), {
      wrapper: wrapper(queryClient),
    });

    result.current.mutate('ma1');

    // Optimistic write should be visible immediately, before the network
    // call resolves.
    await waitFor(() => {
      const cached = queryClient.getQueryData<MoneyAccountDto[]>([
        'money-accounts',
        { includeArchived: false },
      ]);
      expect(cached?.[0]?.archivedAt).not.toBeNull();
    });

    resolveArchive();
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
  });

  it('rolls back the optimistic write if the server rejects the mutation', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queryClient.setQueryData(['money-accounts', { includeArchived: false }], [account()]);
    archiveMock.mockRejectedValueOnce(new Error('nope'));

    const { result } = renderHook(() => useArchiveMoneyAccount(), {
      wrapper: wrapper(queryClient),
    });

    result.current.mutate('ma1');

    await waitFor(() => expect(result.current.isError).toBe(true));

    const cached = queryClient.getQueryData<MoneyAccountDto[]>([
      'money-accounts',
      { includeArchived: false },
    ]);
    expect(cached?.[0]?.archivedAt).toBeNull();
  });

  it('regression: still archives correctly when a detail-shaped cache entry (single object, not an array) coexists with the list', async () => {
    // ['money-accounts', 'ma1'] (detail, single object) shares the
    // 'money-accounts' key prefix with ['money-accounts', {includeArchived}]
    // (list, array) -- a naive `{queryKey: ['money-accounts']}` filter
    // matches both and calling `.map()` on the detail entry's single
    // object throws, silently aborting onMutate before the real API call
    // ever fires. This is exactly the shape Money Account Detail page
    // produces (useMoneyAccount(id) populates the detail entry) while the
    // Archive button is visible, so it's a real, previously-latent bug.
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    queryClient.setQueryData(['money-accounts', { includeArchived: false }], [account()]);
    queryClient.setQueryData(['money-accounts', 'ma1'], account());
    archiveMock.mockResolvedValueOnce(undefined);

    const { result } = renderHook(() => useArchiveMoneyAccount(), {
      wrapper: wrapper(queryClient),
    });

    result.current.mutate('ma1');

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(archiveMock).toHaveBeenCalledWith('ma1');
    expect(
      queryClient.getQueryData<MoneyAccountDto>(['money-accounts', 'ma1'])?.archivedAt,
    ).not.toBeNull();
  });
});

describe('useRenameMoneyAccount', () => {
  it('calls the SDK with id and name, then invalidates the list and detail caches', async () => {
    renameMock.mockResolvedValue(account({ name: 'New Name' }));
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    const { result } = renderHook(() => useRenameMoneyAccount(), {
      wrapper: wrapper(queryClient),
    });

    result.current.mutate({ id: 'ma1', name: 'New Name' });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(renameMock).toHaveBeenCalledWith('ma1', 'New Name');
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['money-accounts'] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['money-accounts', 'ma1'] });
  });

  it('surfaces the backend rejection on failure', async () => {
    renameMock.mockRejectedValue(new Error('nope'));
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    const { result } = renderHook(() => useRenameMoneyAccount(), {
      wrapper: wrapper(queryClient),
    });

    result.current.mutate({ id: 'ma1', name: 'New Name' });

    await waitFor(() => expect(result.current.isError).toBe(true));
  });
});
