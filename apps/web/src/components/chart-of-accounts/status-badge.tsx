import { Badge } from '@/components/ui/badge.js';

export function AccountStatusBadge({ archivedAt }: { archivedAt: string | null }) {
  return archivedAt ? (
    <Badge variant="secondary">Archived</Badge>
  ) : (
    <Badge variant="success">Active</Badge>
  );
}
