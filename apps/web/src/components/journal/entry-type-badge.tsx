import type { JournalEntryType } from '@nfos/shared';
import { Badge } from '@/components/ui/badge.js';
import { entryTypeBadgeVariant, entryTypeLabel } from '@/lib/journal-entry-type.js';

export function EntryTypeBadge({ type }: { type: JournalEntryType }) {
  return <Badge variant={entryTypeBadgeVariant(type)}>{entryTypeLabel(type)}</Badge>;
}
