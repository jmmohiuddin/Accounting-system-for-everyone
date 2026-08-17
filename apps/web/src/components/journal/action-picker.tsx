import * as React from 'react';
import { Search } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Input } from '@/components/ui/input.js';
import { Label } from '@/components/ui/label.js';
import { EmptyNote } from '@/components/ui/empty-note.js';
import { focusRing, microFeedback } from '@/components/ui/component-state.js';

/**
 * **Action Picker** — Document 8 §6.3, PRD screen 2 ("What happened?").
 *
 * Grouped, searchable, keyboard-navigable cards. This is the first screen of
 * the Record flow and therefore the first thing a non-accountant does in the
 * product, so three things it does are deliberate:
 *
 * ── 1. It is a radiogroup, not a row of toggles ──────────────────────────
 *
 * What it replaced was a `<div aria-label="Entry type">` of `aria-pressed`
 * buttons. That told a screen-reader user "button, Expense, not pressed"
 * eight times over: eight independent switches, any number of which could be
 * on at once. The options are mutually exclusive — picking one swaps the
 * entire form below it — so they are `role="radio"` inside one
 * `role="radiogroup"`, and assistive tech says "Expense, radio button, 1 of
 * 8". §6.3 says exactly this about the Segmented Control and the reason is
 * identical here; `segmented-control.tsx` is the sibling implementation.
 *
 * ── 2. Focus moves without selecting ─────────────────────────────────────
 *
 * `SegmentedControl` selects as the arrows move, which is the WAI-ARIA
 * default and right for a view switch: the cost of landing on "Quarter" on
 * the way to "Year" is one re-render. Here the cost is mounting a different
 * form, and arrowing from the top of the list to the bottom would mount and
 * unmount six of them, discarding anything already typed. So the arrows move
 * focus only and Space/Enter commits — the pattern ARIA sanctions for exactly
 * this case. `aria-checked` still marks the current answer, so nothing about
 * the group's meaning changes.
 *
 * ── 3. Grouping is conveyed by the accessible name ───────────────────────
 *
 * A `radiogroup` may not contain nested groups, so the group headings are
 * visible `<h3>`s that each radio references from its own
 * `aria-labelledby` — "Money going out, You paid for something the business
 * needed". The heading is read as part of the option rather than being lost,
 * and the DOM stays a flat, valid radiogroup.
 *
 * Search matches the label, the description and the option's `keywords`,
 * because the word a reader reaches for is usually not the word on the card:
 * "receipt", "bought" and "bill" all mean expense.
 */

export interface ActionPickerOption<T extends string = string> {
  value: T;
  /** A whole label written for this mode — never a term substituted into a
   * sentence (§13.3). */
  label: string;
  /** One sentence saying what this action is for. Always rendered. */
  description: string;
  /** Words search should match that the label and description do not contain. */
  keywords?: readonly string[];
  /** Decorative 16px leading icon — the label always carries the meaning (§17). */
  icon?: LucideIcon;
}

export interface ActionPickerGroup<T extends string = string> {
  id: string;
  /** "Money going out" — what the reader is doing, not a ledger category. */
  label: string;
  options: ActionPickerOption<T>[];
}

export interface ActionPickerProps<T extends string = string> {
  /** The group's accessible name. Required — A-02 has no "it looks obvious" exception. */
  label: string;
  groups: ActionPickerGroup<T>[];
  value: T | null;
  onValueChange: (value: T) => void;
  /** Visible label on the search field (F-01: no placeholder-as-label). */
  searchLabel?: string;
  searchPlaceholder?: string;
  className?: string;
}

function matches(option: ActionPickerOption<string>, query: string): boolean {
  const haystack = [option.label, option.description, ...(option.keywords ?? [])]
    .join(' ')
    .toLowerCase();
  // Every word must appear somewhere, so "paid supplier" finds the supplier
  // payment without the reader having to type the label in order.
  return query
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean)
    .every((word) => haystack.includes(word));
}

export function ActionPicker<T extends string = string>({
  label,
  groups,
  value,
  onValueChange,
  searchLabel = 'Search actions',
  searchPlaceholder = 'paid the rent',
  className,
}: ActionPickerProps<T>) {
  const reactId = React.useId();
  const searchId = `${reactId}-action-search`;
  const groupLabelId = `${reactId}-action-label`;

  const [query, setQuery] = React.useState('');
  const buttonRefs = React.useRef<Array<HTMLButtonElement | null>>([]);

  const visibleGroups = React.useMemo(
    () =>
      groups
        .map((group) => ({
          ...group,
          options: query ? group.options.filter((option) => matches(option, query)) : group.options,
        }))
        .filter((group) => group.options.length > 0),
    [groups, query],
  );

  // One flat list across the groups: the arrows walk the whole picker, so a
  // reader never has to know where one group ends and the next begins.
  const flat = React.useMemo(
    () => visibleGroups.flatMap((group) => group.options.map((option) => option.value)),
    [visibleGroups],
  );
  const totalCount = groups.reduce((count, group) => count + group.options.length, 0);

  const selectedIndex = value === null ? -1 : flat.indexOf(value);
  // Roving tabindex: the whole picker is ONE tab stop, landing on the current
  // answer, or on the first card when nothing is chosen yet.
  const tabStopIndex = selectedIndex >= 0 ? selectedIndex : 0;

  function focusAt(index: number) {
    const count = flat.length;
    if (count === 0) return;
    const next = ((index % count) + count) % count;
    buttonRefs.current[next]?.focus();
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    switch (event.key) {
      case 'ArrowDown':
      case 'ArrowRight':
        event.preventDefault();
        focusAt(index + 1);
        break;
      case 'ArrowUp':
      case 'ArrowLeft':
        event.preventDefault();
        focusAt(index - 1);
        break;
      case 'Home':
        event.preventDefault();
        focusAt(0);
        break;
      case 'End':
        event.preventDefault();
        focusAt(flat.length - 1);
        break;
      case ' ':
      case 'Enter': {
        event.preventDefault();
        const option = flat[index];
        if (option !== undefined) onValueChange(option);
        break;
      }
      default:
        break;
    }
  }

  return (
    <div className={cn('space-y-4', className)}>
      <div className="max-w-sm space-y-1.5">
        {/* F-01: a visible label, and a placeholder that is an example rather
            than an instruction (F-02). */}
        <Label htmlFor={searchId}>{searchLabel}</Label>
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            id={searchId}
            type="search"
            value={query}
            placeholder={searchPlaceholder}
            onChange={(event) => setQuery(event.target.value)}
            className="pl-9"
          />
        </div>
      </div>

      {/* A-07 for the search itself: a filtered list that silently shrinks
          tells a sighted reader everything and a screen-reader user nothing. */}
      <p role="status" className="text-xs text-muted-foreground">
        {query
          ? `${flat.length} of ${totalCount} ${totalCount === 1 ? 'action' : 'actions'} match "${query}"`
          : `${totalCount} ${totalCount === 1 ? 'action' : 'actions'}`}
      </p>

      <span id={groupLabelId} className="sr-only">
        {label}
      </span>

      {flat.length === 0 ? (
        // §11.3 compact: icon, plain-language title, what would appear here,
        // and exactly one action. Never a bare "No results".
        <EmptyNote
          icon={Search}
          title="Nothing here matches that"
          description="Try a word you would use for the money itself — paid, sold, moved, or the name of who it was with."
          actionLabel="Clear the search"
          onAction={() => setQuery('')}
        />
      ) : (
        <div role="radiogroup" aria-labelledby={groupLabelId} className="space-y-5">
          {visibleGroups.map((group) => {
            const headingId = `${reactId}-${group.id}`;
            return (
              <section key={group.id}>
                <h3 id={headingId} className="mb-2 text-xs font-semibold text-muted-foreground">
                  {group.label}
                </h3>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
                  {group.options.map((option) => {
                    // Position in the flattened list, which is what the
                    // arrows and the roving tabindex both count in.
                    const index = flat.indexOf(option.value);
                    const isSelected = option.value === value;
                    const optionLabelId = `${reactId}-${option.value}-label`;
                    const optionDescriptionId = `${reactId}-${option.value}-description`;
                    const Icon = option.icon;

                    return (
                      <button
                        key={option.value}
                        ref={(node) => {
                          buttonRefs.current[index] = node;
                        }}
                        type="button"
                        role="radio"
                        aria-checked={isSelected}
                        // The group heading is read first, so "Money going
                        // out" is part of the option rather than a visual-only
                        // cue a `radiogroup` cannot nest.
                        aria-labelledby={`${headingId} ${optionLabelId}`}
                        aria-describedby={optionDescriptionId}
                        tabIndex={index === tabStopIndex ? 0 : -1}
                        onClick={() => onValueChange(option.value)}
                        onKeyDown={(event) => onKeyDown(event, index)}
                        className={cn(
                          // A-04: a card is far taller than 44px, but the
                          // minimum is stated rather than assumed.
                          'flex min-h-[44px] w-full flex-col items-start gap-1 rounded-lg border p-3 text-left',
                          microFeedback,
                          focusRing,
                          isSelected
                            ? 'border-primary bg-accent'
                            : 'border-border hover:bg-accent/50',
                        )}
                      >
                        <span className="flex items-center gap-2">
                          {Icon && (
                            <Icon
                              className="h-4 w-4 shrink-0 text-muted-foreground"
                              aria-hidden="true"
                            />
                          )}
                          <span id={optionLabelId} className="text-sm font-medium text-foreground">
                            {option.label}
                          </span>
                        </span>
                        <span id={optionDescriptionId} className="text-xs text-muted-foreground">
                          {option.description}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </div>
  );
}
