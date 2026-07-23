import type { DueStatus } from '@nfos/shared';
import { Badge } from '@/components/ui/badge.js';

/** Shared between Client Due and Vendor Due (founder decision
 * 2026-07-23: status/aging is genuinely shared infrastructure). An
 * overdue item is always visually distinguished from an ordinary
 * not-yet-due UNPAID one (DU-03), regardless of which module it's in. */
export function DueStatusBadge({ status, overdue }: { status: DueStatus; overdue: boolean }) {
  if (overdue) return <Badge variant="destructive">Overdue</Badge>;
  if (status === 'PAID') return <Badge variant="success">Paid</Badge>;
  if (status === 'PARTIALLY_PAID') return <Badge variant="warning">Partially Paid</Badge>;
  return <Badge variant="outline">Unpaid</Badge>;
}
