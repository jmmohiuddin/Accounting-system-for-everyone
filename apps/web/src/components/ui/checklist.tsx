import { ArrowRight, CheckCircle2, Circle, ListChecks, Lock } from 'lucide-react';
import * as React from 'react';
import { cn } from '@/lib/utils';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ControlMessage } from '@/components/ui/control-message';
import { EmptyState } from '@/components/empty-state';
import { Skeleton } from '@/components/ui/skeleton';
import {
  containerQueryRoot,
  focusRing,
  resolveInteractivity,
  type ControlStateProps,
} from '@/components/ui/component-state';

/**
 * Checklist — Document 8 §6.3.
 *
 * Period close and onboarding setup. Steps with done / current / upcoming /
 * blocked states.
 *
 * ── FR-140: a blocked step must NAME its blocker ────────────────────────
 *
 * This is enforced by the type, not by a code review. `ChecklistStep` is a
 * discriminated union in which `status: 'blocked'` REQUIRES `blockedBy`, so
 * "Bank reconciliation — Blocked" with no explanation does not compile.
 * A blocked step that cannot say what it is waiting on is worse than no
 * checklist at all: it tells a founder their close is stuck and gives them
 * nothing to do about it.
 *
 * ── Read-only vs disabled, shown side by side ───────────────────────────
 *
 * This component contains both, deliberately and visibly:
 *
 * - A **Viewer** (`readOnly`) sees every step, every status word and every
 *   blocker at full contrast. The action buttons are not rendered — not
 *   greyed out, absent — because there is no action there for them. Nothing
 *   is dimmed, so nothing looks broken.
 * - A step that is `blocked` or `upcoming` keeps its action button and
 *   renders it **disabled** — dimmed, "not right now" — because the action
 *   is genuinely theirs to take, just not yet. The blocker beside it says
 *   when.
 */
export type ChecklistStepStatus = 'done' | 'current' | 'upcoming' | 'blocked';

interface ChecklistStepBase {
  id: string;
  title: string;
  /** What this step is, in plain language. Never accounting jargon. */
  description?: string;
  /** Label for this step's action — "Reconcile now". Omit if there is none. */
  actionLabel?: string;
  onAction?: () => void;
}

export type ChecklistStep =
  | (ChecklistStepBase & {
      status: 'done';
      /** Display-ready completion text from the API — never formatted here. */
      completedLabel?: string;
      blockedBy?: never;
    })
  | (ChecklistStepBase & { status: 'current' | 'upcoming'; blockedBy?: never })
  | (ChecklistStepBase & {
      status: 'blocked';
      /**
       * FR-140. The step, task or fact this one is waiting on, named in
       * plain language: "Bank statement for August hasn't been imported".
       * Required by the type — a blocked step that cannot name its blocker
       * does not compile.
       */
      blockedBy: string;
    });

export interface ChecklistProps extends ControlStateProps {
  /** Accessible name for the list — "August close checklist". Required (A-02). */
  label: string;
  steps: ChecklistStep[];
  /** Optional heading rendered above the list and used as its accessible name. */
  title?: string;
  className?: string;
  emptyTitle?: string;
  emptyDescription?: string;
  emptyActionLabel?: string;
  onEmptyAction?: () => void;
}

const STATUS_PRESENTATION: Record<
  ChecklistStepStatus,
  {
    icon: typeof Circle;
    /** §17/A-03/D6: the word, always. An icon never carries the meaning alone. */
    word: string;
    badge: React.ComponentProps<typeof Badge>['variant'];
    iconClass: string;
  }
> = {
  // These now ARE the `--success` / `--warning` tokens. The comment here
  // used to read "the existing semantic tokens from Badge, in both their
  // light and dark forms", which was written in good faith and was not
  // true: Badge had no tokens to borrow, only raw `emerald-600` /
  // `amber-500` values it had chosen itself, so this file copied a copy.
  // That is exactly how a missing token spreads, and why the fix belonged
  // in `index.css` rather than in any of the four files that had worked
  // around it.
  //
  // The Badge beside each icon carries the word, so the colour is
  // reinforcement, never the message (A-03/D6).
  done: {
    icon: CheckCircle2,
    word: 'Done',
    badge: 'success',
    iconClass: 'text-success',
  },
  current: { icon: ArrowRight, word: 'Now', badge: 'default', iconClass: 'text-foreground' },
  upcoming: { icon: Circle, word: 'Next', badge: 'outline', iconClass: 'text-muted-foreground' },
  blocked: {
    icon: Lock,
    word: 'Blocked',
    badge: 'warning',
    iconClass: 'text-warning',
  },
};

export function Checklist({
  label,
  steps,
  title,
  disabled,
  readOnly,
  loading,
  error,
  className,
  emptyTitle = 'Nothing to close yet',
  emptyDescription = 'The steps for closing this period will appear here once there are entries in it.',
  emptyActionLabel,
  onEmptyAction,
}: ChecklistProps) {
  const baseId = React.useId();
  const errorId = `${baseId}-checklist-error`;
  const readOnlyId = `${baseId}-checklist-readonly`;
  const { isDisabled, isReadOnly } = resolveInteractivity({ disabled, readOnly, loading });

  if (loading) {
    return (
      <div className={cn('flex flex-col gap-3', className)} aria-busy="true" aria-label={label}>
        {[0, 1, 2].map((row) => (
          <Skeleton key={row} className="h-16 w-full rounded-lg" />
        ))}
      </div>
    );
  }

  if (steps.length === 0) {
    return (
      <div className={className}>
        <EmptyState
          icon={ListChecks}
          title={emptyTitle}
          description={emptyDescription}
          actionLabel={emptyActionLabel}
          onAction={onEmptyAction}
        />
      </div>
    );
  }

  const doneCount = steps.filter((step) => step.status === 'done').length;

  return (
    <div className={cn('flex flex-col gap-3', containerQueryRoot, className)}>
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        {title && <h3 className="text-lg font-semibold text-foreground">{title}</h3>}
        {/*
          §10: the count is rendered, never counted up. A figure that scrolls
          through wrong values on its way to the right one is the opposite of
          trustworthy — and on a close checklist, "5 of 9" flashing "3" is a
          founder briefly believing their close regressed.
        */}
        <p className="text-sm tabular-nums text-muted-foreground" aria-live="polite">
          {doneCount} of {steps.length} done
        </p>
      </div>

      <ol aria-label={label} className="flex flex-col gap-2">
        {steps.map((step) => {
          const presentation = STATUS_PRESENTATION[step.status];
          const StatusIcon = presentation.icon;
          const canAct = step.status === 'current';
          const hasAction = Boolean(step.actionLabel && step.onAction);

          return (
            <li
              key={step.id}
              className={cn(
                'flex flex-col gap-3 rounded-lg border p-4',
                // The container query is the point of using one here: this
                // same checklist appears full-width on the Close screen and
                // in a narrow onboarding rail. Wide, the action sits beside
                // the step; narrow, it sits under it — decided by the
                // component's own width, not the window's (§5).
                '[@container_(min-width:34rem)]:flex-row',
                '[@container_(min-width:34rem)]:items-center',
                step.status === 'current' ? 'border-foreground bg-card' : 'border-border',
                // NOTE: `blocked` is NOT dimmed. A blocked step is the most
                // important row on the screen — it is the reason the close
                // is not finished.
                step.status === 'done' && 'bg-muted/40',
              )}
            >
              <div className="flex min-w-0 flex-1 items-start gap-3">
                <StatusIcon
                  className={cn('mt-0.5 h-5 w-5 shrink-0', presentation.iconClass)}
                  aria-hidden="true"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={cn(
                        'text-sm font-medium text-foreground',
                        step.status === 'done' && 'text-muted-foreground',
                      )}
                    >
                      {step.title}
                    </span>
                    <Badge variant={presentation.badge}>{presentation.word}</Badge>
                  </div>

                  {step.description && (
                    <p className="mt-1 text-xs text-muted-foreground">{step.description}</p>
                  )}

                  {step.status === 'done' && step.completedLabel && (
                    <p className="mt-1 text-xs text-muted-foreground">{step.completedLabel}</p>
                  )}

                  {/*
                    FR-140. Rendered as text, in the row, always — never a
                    tooltip, never hover-only (A-05), never an icon alone
                    (§17/D6). The word "Waiting on" is part of the sentence
                    so a black-and-white printout still reads correctly.
                  */}
                  {step.status === 'blocked' && (
                    <p className="mt-1 text-xs text-foreground">
                      <span className="font-semibold">Waiting on:</span> {step.blockedBy}
                    </p>
                  )}
                </div>
              </div>

              {/*
                READ-ONLY: the button is ABSENT, not greyed out. A Viewer is
                scoped, not blocked, and a screen full of dimmed buttons is
                how a scoped user concludes the product is broken (§6.4).
              */}
              {hasAction && !isReadOnly && (
                <Button
                  size="sm"
                  variant={canAct ? 'default' : 'outline'}
                  // DISABLED: "not right now". The step is genuinely theirs
                  // to do — just not until the blocker above clears.
                  disabled={!canAct || isDisabled}
                  onClick={step.onAction}
                  className={cn('shrink-0', focusRing)}
                >
                  {step.actionLabel}
                </Button>
              )}
            </li>
          );
        })}
      </ol>

      {isReadOnly && !error && (
        <ControlMessage id={readOnlyId} tone="readOnly">
          You can see how this close is progressing. Working through the steps is an editor&apos;s
          job.
        </ControlMessage>
      )}
      {error && (
        <ControlMessage id={errorId} tone="error">
          {error}
        </ControlMessage>
      )}
    </div>
  );
}
