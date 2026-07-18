import { useQuery } from '@tanstack/react-query';
import { foundersApi } from '@/api';
import { queryKeys } from '../keys.js';

export function useFounders() {
  return useQuery({ queryKey: queryKeys.founders.all, queryFn: () => foundersApi.listFounders() });
}

export function useFounder(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.founders.detail(id ?? ''),
    queryFn: () => foundersApi.getFounder(id!),
    enabled: Boolean(id),
  });
}

export function useFounderProfile(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.founders.profile(id ?? ''),
    queryFn: () => foundersApi.getFounderProfile(id!),
    enabled: Boolean(id),
  });
}
