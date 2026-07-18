import { useQuery } from '@tanstack/react-query';
import { dashboardApi } from '@/api';
import { queryKeys } from '../keys.js';

export function useDashboard() {
  return useQuery({ queryKey: queryKeys.dashboard, queryFn: () => dashboardApi.getDashboard() });
}
