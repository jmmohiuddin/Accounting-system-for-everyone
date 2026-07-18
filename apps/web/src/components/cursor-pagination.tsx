import { Button } from '@/components/ui/button.js';

export interface CursorPaginationProps {
  hasPrevious: boolean;
  hasNext: boolean;
  onPrevious: () => void;
  onNext: () => void;
  disabled?: boolean;
}

/** Forward-only cursor pagination (the backend returns only `nextCursor`,
 * never a `prevCursor`) — the caller keeps a stack of visited cursors so
 * "Previous" can pop back through pages already seen this session. */
export function CursorPagination({
  hasPrevious,
  hasNext,
  onPrevious,
  onNext,
  disabled,
}: CursorPaginationProps) {
  return (
    <div className="flex items-center justify-end gap-2">
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={onPrevious}
        disabled={disabled || !hasPrevious}
      >
        Previous
      </Button>
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={onNext}
        disabled={disabled || !hasNext}
      >
        Next
      </Button>
    </div>
  );
}
