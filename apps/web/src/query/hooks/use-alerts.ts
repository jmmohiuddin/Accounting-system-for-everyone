import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import * as alertsApi from '@/api/endpoints/alerts.js';

/**
 * Alerts (FR-194).
 *
 * ── Why the keys are not in `src/query/keys.ts` yet ─────────────────────
 *
 * That file is serialised through the team lead this cycle, so the factory
 * lives here and the block to fold in is in the report — same arrangement
 * as `use-close.ts` and `use-payment-calendar.ts`. The literals are the
 * ones that will move.
 *
 * ── What acknowledging invalidates, and what it deliberately does not ───
 *
 * Only `['alerts']`. Saying "seen" changes nothing about the books — not a
 * balance, not a report, not whether the check still fails. It is a record
 * that a person read something. Invalidating anything wider would refetch
 * the whole ledger to reflect a fact about a human, and would make the
 * button feel like it did something to the accounts, which is exactly what
 * it must not do.
 *
 * The dashboard's needs-attention panel (FR-176) is deliberately untouched
 * too: it reports whether the check FAILS, which acknowledgement does not
 * change. An acknowledged alert that cleared the panel would be a dismiss
 * button pretending to be a fix.
 */
export const alertKeys = {
  all: ['alerts'] as const,
  list: (status?: alertsApi.AlertStatus) => ['alerts', { status: status ?? null }] as const,
};

/**
 * `staleTime: 0`, like the verification report this sits beside. An alert
 * list is an answer about a moment, and a cached one shown after somebody
 * acknowledged an alert in another tab would offer a button that does
 * nothing.
 */
export function useAlerts(status?: alertsApi.AlertStatus) {
  return useQuery({
    queryKey: alertKeys.list(status),
    queryFn: () => alertsApi.listAlerts(status ? { status } : {}),
    staleTime: 0,
  });
}

export function useAcknowledgeAlert() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => alertsApi.acknowledgeAlert(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: alertKeys.all });
    },
  });
}
