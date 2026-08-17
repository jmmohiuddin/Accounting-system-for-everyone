import { useQuery } from '@tanstack/react-query';
import { getPaymentCalendar, type PaymentCalendarQuery } from '@/api/endpoints/payment-calendar.js';

/**
 * The payment calendar (FR-86).
 *
 * ── Why the key is not in `src/query/keys.ts` yet ───────────────────────
 *
 * `keys.ts` is serialised through the team lead this pass, so the factory
 * lives here and the exact block to fold into `queryKeys` is in the
 * report. The literal is the one that will move.
 *
 * ── Why the prefix is its own, and what has to invalidate it ────────────
 *
 * `['payment-calendar']` is a root rather than a branch of `vendor-due` or
 * `client-due`, because this report reads FIVE registers — bills,
 * invoices, subscriptions, loans and money-location balances — and nesting
 * it under any one of them would attach it to a quarter of the events that
 * can change it.
 *
 * The consequence is that no existing mutation invalidates it today.
 * Recording a payment against a bill leaves this screen showing the bill
 * as still due until the window is re-focused. That is a real, named gap
 * and it is in the report: the fix is one prefix added to the invalidation
 * sets that already exist for those registers, in files this task does not
 * own. `refetchOnWindowFocus` is left at its default in the meantime,
 * which closes it for the common case of paying something in another tab
 * and coming back.
 *
 * ── The window is part of the key ───────────────────────────────────────
 *
 * A calendar for the next 90 days and a calendar for October are different
 * answers. Caching them under one key would serve one question's answer to
 * the other, which on this report is indistinguishable from being wrong
 * about when the money runs out.
 */
export const paymentCalendarKeys = {
  all: ['payment-calendar'] as const,
  window: (query: PaymentCalendarQuery) =>
    ['payment-calendar', { from: query.from ?? null, to: query.to ?? null }] as const,
};

export function usePaymentCalendar(query: PaymentCalendarQuery = {}) {
  return useQuery({
    queryKey: paymentCalendarKeys.window(query),
    queryFn: () => getPaymentCalendar(query),
  });
}
