import { useQuery } from '@tanstack/react-query';
import { timelineApi } from '@/api';
import type { TimelineFilters } from '@/api/endpoints/timeline.js';
import { queryKeys } from '../keys.js';

export function useTimeline(filters: TimelineFilters = {}) {
  return useQuery({
    queryKey: queryKeys.timeline.list(filters),
    queryFn: () => timelineApi.getTimeline(filters),
  });
}
