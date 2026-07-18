import { Badge } from '@/components/ui/badge.js';

export function MoneyAccountStatusBadge({ archivedAt }: { archivedAt: string | null }) {
  return archivedAt ? (
    <Badge variant="secondary">Archived</Badge>
  ) : (
    <Badge variant="success">Active</Badge>
  );
}
