import { Layers, Loader2 } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import * as React from 'react';
import { cn } from '@/lib/utils';
import { ControlMessage } from '@/components/ui/control-message';
import { EmptyNote } from '@/components/ui/empty-note';
import {
  disabledControl,
  focusRing,
  microFeedback,
  touchTarget,
  type ControlStateProps,
} from '@/components/ui/component-state';

/**
 * Tabs — Document 8 §6.3.
 *
 * Sub-views within ONE record: ledger vs. T-account, product overview vs.
 * cost layers. Underline style, keyboard-navigable, **one row only, never
 * nested.**
 *
 * ── The two constraints, and why they are enforced in code ──────────────
 *
 * **One row only.** The tablist is `flex-nowrap` with horizontal overflow
 * scrolling, so a seventh tab scrolls rather than wrapping onto a second
 * line. A wrapped tab row destroys the one thing a tab strip communicates —
 * that these are siblings at one level — and on a phone it silently eats a
 * third of the screen.
 *
 * **Never nested.** A nested tab strip makes it impossible to tell which
 * level a given tab belongs to, and the fix is always a different
 * information architecture, not a second row. `Tabs` therefore puts itself
 * in context and warns in development if it finds itself already inside
 * another `Tabs`. If you need a second axis of navigation, use a
 * `SegmentedControl` inside the panel — it reads as a *view switch within
 * this tab*, which is what you actually meant.
 *
 * ── Read-only ───────────────────────────────────────────────────────────
 *
 * `Tabs` deliberately has NO read-only state. Moving between sub-views of a
 * record is reading, not editing: a Viewer switching from "Overview" to
 * "Cost layers" changes nothing and must not be prevented from doing it.
 * A single tab can be `disabled` ("this record has no cost layers yet"),
 * which is the "not right now" case §6.4 describes. See the design system
 * entry for the documented gap this raised.
 */
export interface TabItem {
  value: string;
  label: string;
  /** Optional 16px leading icon. The label always carries the meaning (§17). */
  icon?: LucideIcon;
  /** Trailing count/status. Rendered as text, never as a bare coloured dot. */
  hint?: string;
  /** "Not right now" — dimmed, skipped by the arrow keys, not selectable. */
  disabled?: boolean;
  /** Plain-language reason the tab is unavailable, announced with it. */
  disabledReason?: string;
}

export interface TabsProps extends Omit<ControlStateProps, 'readOnly'> {
  /** Accessible name for the tablist — "Product views". Required (A-02). */
  label: string;
  items: TabItem[];
  value: string;
  onValueChange: (value: string) => void;
  children?: React.ReactNode;
  className?: string;
  emptyTitle?: string;
  emptyDescription?: string;
}

interface TabsContextValue {
  baseId: string;
  value: string;
}

const TabsContext = React.createContext<TabsContextValue | null>(null);
/** Set to `true` inside a rendered `TabPanel` so nesting can be detected. */
const InsideTabsContext = React.createContext(false);

export function Tabs({
  label,
  items,
  value,
  onValueChange,
  children,
  disabled,
  loading,
  error,
  className,
  emptyTitle = 'No sub-views for this record',
  emptyDescription = 'Different ways of looking at this record will appear here as it gains history.',
}: TabsProps) {
  const baseId = React.useId();
  const nested = React.useContext(InsideTabsContext);
  const refs = React.useRef<Array<HTMLButtonElement | null>>([]);
  const errorId = `${baseId}-tabs-error`;

  React.useEffect(() => {
    if (nested && import.meta.env.DEV) {
      // Not a thrown error: a design-system violation must not take a
      // founder's screen down mid-session. It must be impossible to miss in
      // development and impossible to ship past review.
      console.error(
        'Tabs: nested tab strips are not allowed (Document 8 §6.3, "one row only; never nested"). ' +
          'Use a SegmentedControl inside the panel instead.',
      );
    }
  }, [nested]);

  const contextValue = React.useMemo<TabsContextValue>(() => ({ baseId, value }), [baseId, value]);

  if (items.length === 0) {
    return (
      <div className={className}>
        <EmptyNote icon={Layers} title={emptyTitle} description={emptyDescription} />
      </div>
    );
  }

  function moveTo(startIndex: number, step: number) {
    if (disabled || loading) return;
    const count = items.length;
    for (let hop = 1; hop <= count; hop += 1) {
      const next = (startIndex + step * hop + count * count) % count;
      const item = items[next];
      if (!item || item.disabled) continue;
      refs.current[next]?.focus();
      onValueChange(item.value);
      return;
    }
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLButtonElement>, index: number) {
    switch (event.key) {
      // Horizontal only: a one-row tab strip has no vertical axis, and
      // claiming one would trap a keyboard user pressing ArrowDown to scroll.
      case 'ArrowRight':
        event.preventDefault();
        moveTo(index, 1);
        break;
      case 'ArrowLeft':
        event.preventDefault();
        moveTo(index, -1);
        break;
      case 'Home':
        event.preventDefault();
        moveTo(-1, 1);
        break;
      case 'End':
        event.preventDefault();
        moveTo(items.length, -1);
        break;
      default:
        break;
    }
  }

  const activeIndex = items.findIndex((item) => item.value === value);
  const firstEnabled = items.findIndex((item) => !item.disabled);
  const tabStopIndex = activeIndex >= 0 ? activeIndex : firstEnabled;

  return (
    <TabsContext.Provider value={contextValue}>
      <div className={cn('flex flex-col gap-4', className)}>
        <div
          role="tablist"
          aria-label={label}
          aria-busy={loading || undefined}
          // ONE ROW ONLY: nowrap + scroll. Never `flex-wrap`.
          className={cn(
            'flex w-full flex-nowrap items-stretch gap-1 overflow-x-auto border-b border-border',
            disabled && 'pointer-events-none opacity-50',
          )}
        >
          {items.map((item, index) => {
            const isActive = item.value === value;
            const Icon = item.icon;
            const tabId = `${baseId}-tab-${item.value}`;
            const panelId = `${baseId}-panel-${item.value}`;

            return (
              <button
                key={item.value}
                id={tabId}
                ref={(node) => {
                  refs.current[index] = node;
                }}
                type="button"
                role="tab"
                aria-selected={isActive}
                aria-controls={panelId}
                disabled={Boolean(item.disabled) || disabled || loading}
                tabIndex={index === tabStopIndex ? 0 : -1}
                onClick={() => !item.disabled && onValueChange(item.value)}
                onKeyDown={(event) => onKeyDown(event, index)}
                className={cn(
                  'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap',
                  'rounded-t-md px-4 text-sm',
                  touchTarget,
                  microFeedback,
                  focusRing,
                  disabledControl,
                  // Underline style: a 2px rule under the active tab, drawn
                  // on top of the tablist's own 1px border.
                  '-mb-px border-b-2',
                  isActive
                    ? 'border-b-foreground font-semibold text-foreground'
                    : 'border-b-transparent font-medium text-muted-foreground',
                  !isActive && !item.disabled && 'hover:border-b-border hover:text-foreground',
                  !isActive && !item.disabled && 'active:text-foreground',
                )}
              >
                {loading && isActive ? (
                  <Loader2
                    className="h-4 w-4 shrink-0 animate-spin motion-reduce:animate-none"
                    aria-hidden="true"
                  />
                ) : (
                  Icon && <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
                )}
                {item.label}
                {item.hint && (
                  <span className="text-xs font-normal text-muted-foreground">{item.hint}</span>
                )}
                {/* A-05: the reason a tab is unavailable is rendered, not
                    hidden in a `title` only a mouse can reach. */}
                {item.disabled && item.disabledReason && (
                  <span className="text-xs font-normal text-muted-foreground">
                    — {item.disabledReason}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {error && (
          <ControlMessage id={errorId} tone="error">
            {error}
          </ControlMessage>
        )}

        <InsideTabsContext.Provider value={true}>{children}</InsideTabsContext.Provider>
      </div>
    </TabsContext.Provider>
  );
}

export interface TabPanelProps {
  value: string;
  children: React.ReactNode;
  className?: string;
}

/**
 * The panel for one tab. Always rendered and always present in the DOM,
 * hidden via the `hidden` attribute rather than conditional rendering — the
 * same reasoning as the design system's Disclosure pattern: assistive tech
 * and tests both see one stable region, and `aria-controls` never points at
 * an element that is not there.
 */
export function TabPanel({ value, children, className }: TabPanelProps) {
  const context = React.useContext(TabsContext);
  if (!context) {
    throw new Error('TabPanel must be rendered inside a Tabs.');
  }
  const isActive = context.value === value;

  return (
    <div
      id={`${context.baseId}-panel-${value}`}
      role="tabpanel"
      aria-labelledby={`${context.baseId}-tab-${value}`}
      hidden={!isActive}
      // A-01: the panel is focusable so a keyboard user can Tab out of the
      // tablist straight into the content it controls.
      tabIndex={isActive ? 0 : -1}
      className={cn(focusRing, 'rounded-md', className)}
    >
      {children}
    </div>
  );
}
