import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';

/**
 * The compact form of the one empty-state pattern (§11.3).
 *
 * `EmptyState` (`components/empty-state.tsx`) is a 64px-tall centred block —
 * correct for an empty table or list, absurd for an empty Segmented Control
 * or an empty row of Filter Chips, where the control itself is 44px tall and
 * a centred block would be larger than the thing it replaces.
 *
 * This is a LAYOUT variant of that pattern, not a second pattern: §11.3's
 * four required parts are all still here and still required — an icon, a
 * plain-language title, a description of what will appear here, and (where
 * there is an obvious next step) exactly one action. It is laid out on one
 * line instead of four. There is deliberately no way to render it as a bare
 * "No data".
 */
export interface EmptyNoteProps {
  icon: LucideIcon;
  /** Plain language, not a status code. "No aging buckets configured yet." */
  title: string;
  /** What will appear here once there is something to show. */
  description: string;
  actionLabel?: string;
  onAction?: () => void;
  className?: string;
}

export function EmptyNote({
  icon: Icon,
  title,
  description,
  actionLabel,
  onAction,
  className,
}: EmptyNoteProps) {
  return (
    <div
      className={cn(
        'flex flex-wrap items-center gap-3 rounded-md border border-dashed border-border px-4 py-3',
        className,
      )}
    >
      <Icon className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
      <div className="min-w-0 flex-1">
        <p className="text-sm font-medium text-foreground">{title}</p>
        <p className="text-xs text-muted-foreground">{description}</p>
      </div>
      {actionLabel && onAction && (
        <Button size="sm" variant="outline" onClick={onAction}>
          {actionLabel}
        </Button>
      )}
    </div>
  );
}
