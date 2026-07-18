import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import type { MoneyAccountDto } from '@nfos/shared';
import { useArchiveMoneyAccount, useMoneyAccounts } from './hooks/use-money-accounts.js';

const { listMock, archiveMock } = vi.hoisted(() => ({
  listMock: vi.fn(),
  archiveMock: vi.fn(),
}));
vi.mock('@/api', async () => {
  const actual = await vi.importActual<typeof import('@/api')>('@/api');
  return {
    ...actual,
    moneyAccountsApi: { listMoneyAccounts: listMock, archiveMoneyAccount: archiveMock },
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
});
