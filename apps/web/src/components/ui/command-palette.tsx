import * as DialogPrimitive from '@radix-ui/react-dialog';
import { Loader2, Search } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import * as React from 'react';
import { cn } from '@/lib/utils';
import { ControlMessage } from '@/components/ui/control-message';
import { EmptyNote } from '@/components/ui/empty-note';
import { DialogDescription, DialogTitle } from '@/components/ui/dialog';
import {
  disabledControl,
  focusRing,
  microFeedback,
  overlayMotion,
} from '@/components/ui/component-state';
import type { ControlStateProps } from '@/components/ui/component-state';

/**
 * Command Palette — Document 8 §6.3. Global search, ⌘K / Ctrl-K.
 *
 * ── Built on Dialog, not on a new overlay ───────────────────────────────
 *
 * The design system says every modal is `Dialog` and no screen builds its
 * own overlay, so this composes the Radix primitives `dialog.tsx` already
 * wraps rather than introducing a second modal implementation. It reaches
 * for `DialogPrimitive.Content` directly instead of the app's
 * `DialogContent` for exactly one reason: `DialogContent` renders a fixed
 * close button in its top-right corner, which would sit on top of the
 * search field. Escape, the overlay click, the focus trap and the scroll
 * lock are all still Radix's, unchanged.
 *
 * ── The combobox contract ───────────────────────────────────────────────
 *
 * The input is `role="combobox"` owning a `role="listbox"`, with
 * `aria-activedescendant` pointing at the highlighted option. DOM focus
 * never leaves the input, so typing and arrowing work in the order a user
 * actually does them. Arrow keys move, Home/End jump, Enter opens, Escape
 * closes. Disabled options are skipped by the arrows, never landed on.
 *
 * ── Read-only is omitted; `disabled` is NOT ─────────────────────────────
 *
 * The palette has no read-only state, and this is a deliberate omission
 * rather than an oversight. §6.4's exemption is explicit: `readOnly` is
 * meaningless for NAVIGATION, and a palette is a way of *reaching* things.
 * What a Viewer may reach is a question about the result set, answered by
 * the caller who builds `items`, not by a mode on the overlay. A palette
 * that listed actions a Viewer cannot take and then refused them would be
 * the exact "feels broken rather than scoped" failure §6.4 warns about.
 *
 * `disabled` carries no such exemption and was previously omitted with it,
 * which was an over-reading of the same sentence. "Not right now" is a real
 * and different fact about a search overlay — the books are mid-restore,
 * the session is re-authenticating — and a caller with no way to say it
 * ends up building a second overlay to say it instead, which is how a
 * design system acquires two of everything. Disabled here means the
 * shortcut does not open the palette, the field does not accept typing, and
 * nothing in the list can be chosen.
 */
export interface CommandPaletteItem {
  id: string;
  /** What the user reads and what the search matches on. */
  label: string;
  /** Secondary line — "Customer · Dhaka" or a keyboard hint. Rendered as text. */
  hint?: string;
  /** Optional grouping header — "Go to", "Record", "Reports". */
  group?: string;
  /** Optional 16px leading icon. Decorative; the label carries the meaning. */
  icon?: LucideIcon;
  /** Extra search terms that never render — "AR", "receivables". */
  keywords?: string[];
  /** "Not right now" — dimmed, skipped by the arrows, not selectable. */
  disabled?: boolean;
  /** Plain-language reason, rendered beside the item (never hover-only). */
  disabledReason?: string;
}

export interface CommandPaletteProps extends Omit<ControlStateProps, 'readOnly'> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  items: CommandPaletteItem[];
  onSelect: (item: CommandPaletteItem) => void;
  placeholder?: string;
  /**
   * Controlled query. Supply it (with `onQueryChange`) when the caller is
   * searching server-side — `items` is then used exactly as given and no
   * local filtering happens, because filtering a page of server results
   * client-side hides matches that exist.
   */
  query?: string;
  onQueryChange?: (query: string) => void;
  /** Set `false` to take ⌘K / Ctrl-K over yourself. */
  registerShortcut?: boolean;
  emptyTitle?: string;
  emptyDescription?: string;
  className?: string;
}

/** Case-insensitive match on the label, the hint and the hidden keywords. */
function matches(item: CommandPaletteItem, query: string): boolean {
  if (!query) return true;
  const needle = query.toLowerCase();
  return [item.label, item.hint ?? '', ...(item.keywords ?? [])].some((haystack) =>
    haystack.toLowerCase().includes(needle),
  );
}

export function CommandPalette({
  open,
  onOpenChange,
  items,
  onSelect,
  placeholder = 'Search customers, entries, reports…',
  query: controlledQuery,
  onQueryChange,
  registerShortcut = true,
  disabled = false,
  loading,
  error,
  emptyTitle = 'Nothing matches that',
  emptyDescription = 'Customers, suppliers, entries and reports all turn up here. Try a shorter word.',
  className,
}: CommandPaletteProps) {
  const baseId = React.useId();
  const inputId = `${baseId}-command-input`;
  const listId = `${baseId}-command-list`;
  const errorId = `${baseId}-command-error`;

  const isControlled = controlledQuery !== undefined;
  const [localQuery, setLocalQuery] = React.useState('');
  const query = isControlled ? controlledQuery : localQuery;
  const [activeIndex, setActiveIndex] = React.useState(0);

  // ⌘K on macOS, Ctrl-K everywhere else. A disabled palette does not claim
  // the shortcut — a keystroke that opens an overlay which then refuses
  // everything is worse than a keystroke that does nothing.
  React.useEffect(() => {
    if (!registerShortcut || disabled) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key.toLowerCase() === 'k' && (event.metaKey || event.ctrlKey)) {
        event.preventDefault();
        onOpenChange(!open);
      }
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [registerShortcut, disabled, onOpenChange, open]);

  const results = React.useMemo(
    // A server-searching caller has already filtered; filtering again here
    // would drop matches the server found.
    () => (isControlled ? items : items.filter((item) => matches(item, query))),
    [isControlled, items, query],
  );

  // Reset to the top whenever the result set changes, so Enter never opens
  // whatever happens to be sitting at the old index.
  React.useEffect(() => {
    setActiveIndex(results.findIndex((item) => !item.disabled));
  }, [results]);

  React.useEffect(() => {
    if (!open && !isControlled) setLocalQuery('');
  }, [open, isControlled]);

  function move(step: number) {
    if (results.length === 0) return;
    setActiveIndex((current) => {
      const start = current < 0 ? (step > 0 ? -1 : results.length) : current;
      for (let hop = 1; hop <= results.length; hop += 1) {
        const next = (start + step * hop + results.length * results.length) % results.length;
        if (!results[next]?.disabled) return next;
      }
      return current;
    });
  }

  function commit() {
    if (disabled) return;
    const item = results[activeIndex];
    if (!item || item.disabled) return;
    onSelect(item);
  }

  function onInputKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (disabled) return;
    switch (event.key) {
      case 'ArrowDown':
        event.preventDefault();
        move(1);
        break;
      case 'ArrowUp':
        event.preventDefault();
        move(-1);
        break;
      case 'Home':
        event.preventDefault();
        setActiveIndex(results.findIndex((item) => !item.disabled));
        break;
      case 'End': {
        event.preventDefault();
        const last = [...results].reverse().findIndex((item) => !item.disabled);
        if (last >= 0) setActiveIndex(results.length - 1 - last);
        break;
      }
      case 'Enter':
        event.preventDefault();
        commit();
        break;
      default:
        break;
    }
  }

  const activeItem = results[activeIndex];
  let lastGroup: string | undefined;

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Overlay className={cn('fixed inset-0 z-50 bg-black/50', overlayMotion)} />
        <DialogPrimitive.Content
          className={cn(
            'fixed left-1/2 top-24 z-50 w-full max-w-xl -translate-x-1/2 overflow-hidden',
            'rounded-lg border border-border bg-background shadow-lg',
            overlayMotion,
            className,
          )}
        >
          {/* Radix requires both; they are the palette's accessible name and
              description, not decoration. */}
          <DialogTitle className="sr-only">Search</DialogTitle>
          <DialogDescription className="sr-only">
            Type to find a customer, an entry or a report. Use the arrow keys to move and Enter to
            open.
          </DialogDescription>

          <div className="flex items-center gap-3 border-b border-border px-4">
            {loading ? (
              <Loader2
                className="h-5 w-5 shrink-0 animate-spin text-muted-foreground motion-reduce:animate-none"
                aria-hidden="true"
              />
            ) : (
              <Search className="h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
            )}
            <input
              id={inputId}
              type="text"
              role="combobox"
              autoFocus
              autoComplete="off"
              aria-expanded={true}
              aria-controls={listId}
              aria-autocomplete="list"
              aria-label="Search"
              aria-activedescendant={activeItem ? `${baseId}-option-${activeItem.id}` : undefined}
              aria-busy={loading || undefined}
              aria-invalid={error ? true : undefined}
              aria-describedby={error ? errorId : undefined}
              // Disabled, not read-only: "not right now", dimmed and out of
              // the tab order — see the note at the top of this file.
              disabled={disabled}
              placeholder={placeholder}
              value={query}
              onChange={(event) => {
                if (disabled) return;
                const next = event.target.value;
                if (isControlled) onQueryChange?.(next);
                else setLocalQuery(next);
              }}
              onKeyDown={onInputKeyDown}
              className={cn(
                'h-14 w-full bg-transparent text-sm text-foreground outline-none',
                'placeholder:text-muted-foreground',
                disabledControl,
              )}
            />
          </div>

          <div className="max-h-80 overflow-y-auto p-2">
            {error && (
              <ControlMessage id={errorId} tone="error" className="px-2 py-3">
                {error}
              </ControlMessage>
            )}

            {!error && results.length === 0 && (
              <EmptyNote
                icon={Search}
                title={emptyTitle}
                description={emptyDescription}
                className="border-0"
              />
            )}

            <ul id={listId} role="listbox" aria-label="Results" className="flex flex-col gap-1">
              {results.map((item, index) => {
                const Icon = item.icon;
                const isActive = index === activeIndex;
                const showGroup = item.group !== undefined && item.group !== lastGroup;
                lastGroup = item.group;

                return (
                  <React.Fragment key={item.id}>
                    {showGroup && (
                      <li
                        role="presentation"
                        className="px-3 pb-1 pt-3 text-xs font-semibold text-muted-foreground"
                      >
                        {item.group}
                      </li>
                    )}
                    <li
                      id={`${baseId}-option-${item.id}`}
                      role="option"
                      aria-selected={isActive}
                      aria-disabled={item.disabled || disabled || undefined}
                      onClick={() => {
                        if (item.disabled || disabled) return;
                        setActiveIndex(index);
                        onSelect(item);
                      }}
                      onMouseMove={() => !item.disabled && setActiveIndex(index)}
                      className={cn(
                        'flex min-h-11 cursor-pointer select-none items-center gap-3 rounded-md px-3 py-2',
                        microFeedback,
                        disabledControl,
                        focusRing,
                        // The highlight follows `aria-activedescendant`, so a
                        // keyboard user sees exactly what a mouse user sees —
                        // this is never a hover-only affordance (A-05).
                        isActive ? 'bg-muted text-foreground' : 'text-foreground',
                      )}
                    >
                      {Icon && (
                        <Icon
                          className="h-4 w-4 shrink-0 text-muted-foreground"
                          aria-hidden="true"
                        />
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm">{item.label}</span>
                        {(item.hint || (item.disabled && item.disabledReason)) && (
                          <span className="block truncate text-xs text-muted-foreground">
                            {item.disabled && item.disabledReason ? item.disabledReason : item.hint}
                          </span>
                        )}
                      </span>
                    </li>
                  </React.Fragment>
                );
              })}
            </ul>
          </div>

          <div className="border-t border-border px-4 py-2 text-xs text-muted-foreground">
            Arrow keys to move · Enter to open · Esc to close
          </div>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
