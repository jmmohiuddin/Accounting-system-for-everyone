import { QueryClient } from '@tanstack/react-query';
import { describe, expect, it } from 'vitest';
import { invalidateForEvent } from './invalidation.js';

describe('invalidateForEvent', () => {
  it('invalidates every affected query prefix for a journal.posted event', async () => {
    const queryClient = new QueryClient();
    for (const key of [
      'journal',
      'timeline',
      'money-accounts',
      'founders',
      'reports',
      'financial',
      'dashboard',
    ]) {
      queryClient.setQueryData([key], { stub: true });
    }
    const invalidateSpy: string[] = [];
    const original = queryClient.invalidateQueries.bind(queryClient);
    queryClient.invalidateQueries = (async (filters: { queryKey?: readonly unknown[] }) => {
      invalidateSpy.push(String(filters.queryKey?.[0]));
      return original(filters);
    }) as typeof queryClient.invalidateQueries;

    invalidateForEvent(queryClient, 'journal.posted');

    expect(invalidateSpy.sort()).toEqual(
      [
        'dashboard',
        'financial',
        'founders',
        'journal',
        'money-accounts',
        'reports',
        'timeline',
      ].sort(),
    );
  });

  it('a narrow event (money-account.archived) invalidates only its own affected prefixes', () => {
    const queryClient = new QueryClient();
    const invalidateSpy: string[] = [];
    const original = queryClient.invalidateQueries.bind(queryClient);
    queryClient.invalidateQueries = (async (filters: { queryKey?: readonly unknown[] }) => {
      invalidateSpy.push(String(filters.queryKey?.[0]));
      return original(filters);
    }) as typeof queryClient.invalidateQueries;

    invalidateForEvent(queryClient, 'money-account.archived');

    expect(invalidateSpy.sort()).toEqual(['dashboard', 'money-accounts'].sort());
  });

  it('an unrecognized event type is a safe no-op, never a throw', () => {
    const queryClient = new QueryClient();
    expect(() => invalidateForEvent(queryClient, 'some.unknown.event')).not.toThrow();
  });
});
