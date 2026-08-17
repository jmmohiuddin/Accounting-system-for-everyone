import { AlertTriangle, Info, Lock } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/**
 * The inline message that sits under a control — the shared rendering for
 * the `error` state of every §6.3 primitive, plus the two neighbouring
 * notes those components need ("read-only, and here is why" and a plain
 * hint).
 *
 * Three rules are baked in rather than left to each caller:
 *
 * 1. **§11.2 / A-11** — an error is programmatically associated with its
 *    control, so this always renders with a stable `id` the control points
 *    at via `aria-describedby`, and carries `role="alert"` so a screen
 *    reader hears it when it appears.
 * 2. **A-03 / D6 / §17** — the icon never carries the meaning. Every
 *    message renders a WORD ("Couldn't load", "Read-only") beside its icon,
 *    because a red triangle next to a figure means nothing on its own, and
 *    means nothing at all on a black-and-white printout (§12 of the design
 *    system).
 * 3. **§11.2** — errors are never a toast. This is content the reader acts
 *    on, in place, not a notification they dismiss.
 */
export type ControlMessageTone = 'error' | 'readOnly' | 'hint';

const TONES: Record<
  ControlMessageTone,
  { icon: typeof Info; word: string; className: string; live: boolean }
> = {
  // `destructive` is the existing semantic token — not a new colour (G-01).
  error: {
    icon: AlertTriangle,
    word: "Couldn't do that",
    className: 'text-destructive',
    live: true,
  },
  // Read-only is NOT an error and NOT a disabled state, so it is neither
  // destructive-coloured nor dimmed — it is a plain, fully legible note
  // (§6.4).
  readOnly: { icon: Lock, word: 'Read-only', className: 'text-muted-foreground', live: false },
  hint: { icon: Info, word: '', className: 'text-muted-foreground', live: false },
};

export interface ControlMessageProps {
  /** Must match the control's `aria-describedby`. */
  id: string;
  tone: ControlMessageTone;
  /** Plain language: what happened, why, and what to do (§11.2). */
  children: ReactNode;
  /**
   * Overrides the leading word. Supply one whenever a more specific word is
   * truer than the default — but it can never be removed, only replaced.
   */
  word?: string;
  className?: string;
}

export function ControlMessage({ id, tone, children, word, className }: ControlMessageProps) {
  const { icon: Icon, word: defaultWord, className: toneClass, live } = TONES[tone];
  const leadingWord = word ?? defaultWord;

  return (
    <p
      id={id}
      role={live ? 'alert' : undefined}
      className={cn('flex items-start gap-2 text-xs', toneClass, className)}
    >
      <Icon className="mt-px h-4 w-4 shrink-0" aria-hidden="true" />
      <span>
        {leadingWord && <span className="font-semibold">{leadingWord}. </span>}
        {children}
      </span>
    </p>
  );
}
