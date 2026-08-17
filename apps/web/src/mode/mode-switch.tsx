import { useRef, type KeyboardEvent } from 'react';
import { cn } from '@/lib/utils.js';
import { MODES, useMode, type Mode } from './mode-context.js';

const OPTIONS: { mode: Mode; label: string }[] = [
  { mode: 'SIMPLE', label: 'Simple' },
  { mode: 'ACCOUNTING', label: 'Accounting' },
];

/**
 * Document 8 §6.3 "Mode Switch" · DD-02 · M-04.
 *
 * **Header, always visible — never in the user menu.** DD-02 settles this:
 * "In the menu it will not be discovered, and G-05 depends on discovery."
 * The switch is an invitation (§2.4), and an invitation nobody can see is
 * not one. `AppShell` renders it in the persistent header at every
 * breakpoint, which is the whole of its placement contract.
 *
 * **Two states, no third.** No "auto", no "remember", no per-screen
 * override. §6.3 says two states and §2.1 describes exactly two readers.
 *
 * **`radiogroup`, not two toggle buttons** (§6.3, Segmented Control): the
 * options are mutually exclusive and assistive technology should say so.
 * A pair of toggles would announce two independent on/off controls, which
 * is a different and wrong statement about the product.
 *
 * Accessibility (A-01/A-02/A-04/A-05):
 * - Roving tabindex — one Tab stop for the group, arrows move within it,
 *   which is the standard radiogroup keyboard model.
 * - Each option has a real accessible name and `aria-checked`.
 * - 44×44px minimum touch target (Design System §14).
 * - Selection is by click or key, never by hover; the selected state is a
 *   background *and* `aria-checked`, never colour alone (§17).
 *
 * No new token: `border`, `card`, `accent`, `foreground`, `muted-foreground`
 * and the existing `min-h-[44px]` used by the sidebar links — G-01 satisfied
 * without introducing anything.
 */
export function ModeSwitch({ className }: { className?: string }) {
  const { mode, setMode } = useMode();
  const groupRef = useRef<HTMLDivElement>(null);

  function focusMode(next: Mode) {
    setMode(next);
    // Keep focus on the option the user just chose, as a radiogroup does.
    groupRef.current?.querySelector<HTMLButtonElement>(`[data-mode="${next}"]`)?.focus();
  }

  function handleKeyDown(event: KeyboardEvent<HTMLButtonElement>) {
    const index = MODES.indexOf(mode);
    switch (event.key) {
      case 'ArrowRight':
      case 'ArrowDown':
        event.preventDefault();
        focusMode(MODES[(index + 1) % MODES.length]!);
        break;
      case 'ArrowLeft':
      case 'ArrowUp':
        event.preventDefault();
        focusMode(MODES[(index - 1 + MODES.length) % MODES.length]!);
        break;
      case 'Home':
        event.preventDefault();
        focusMode(MODES[0]!);
        break;
      case 'End':
        event.preventDefault();
        focusMode(MODES[MODES.length - 1]!);
        break;
      default:
        break;
    }
  }

  return (
    <div
      ref={groupRef}
      role="radiogroup"
      aria-label="View mode"
      className={cn(
        'inline-flex shrink-0 items-center rounded-md border border-border bg-card p-0.5',
        className,
      )}
    >
      {OPTIONS.map((option) => {
        const selected = option.mode === mode;
        return (
          <button
            key={option.mode}
            type="button"
            role="radio"
            data-mode={option.mode}
            aria-checked={selected}
            tabIndex={selected ? 0 : -1}
            onClick={() => setMode(option.mode)}
            onKeyDown={handleKeyDown}
            className={cn(
              'flex min-h-[44px] min-w-[44px] items-center justify-center rounded px-3 text-sm font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2',
              selected
                ? 'bg-accent text-foreground'
                : 'text-muted-foreground hover:text-foreground',
            )}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
