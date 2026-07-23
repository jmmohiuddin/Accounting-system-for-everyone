import type { InvoiceDueStatus } from '@nfos/shared';
import { Badge } from '@/components/ui/badge.js';

/** DU-03: overdue is visually distinguished from an ordinary unpaid
 * invoice that's simply not due yet. */
export function InvoiceStatusBadge({
  status,
  overdue,
}: {
  status: InvoiceDueStatus;
  overdue: boolean;
}) {
  if (overdue) return <Badge variant="destructive">Overdue</Badge>;
  if (status === 'PAID') return <Badge variant="success">Paid</Badge>;
  if (status === 'PARTIALLY_PAID') return <Badge variant="warning">Partially Paid</Badge>;
  return <Badge variant="outline">Unpaid</Badge>;
}
