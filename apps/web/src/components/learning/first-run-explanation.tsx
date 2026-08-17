import { Info } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { Link } from 'react-router-dom';
import { Button } from '@/components/ui/button.js';
import { cn } from '@/lib/utils';
import { firstRunNote } from './first-run-content.js';
import { hasSeenFirstRun, markFirstRunSeen } from './first-run-storage.js';
import { useLearningContext } from './learning-context.js';

/**
 * First-run explanation (FR-183).
 *
 * Inline where the thing just happened (D5), dismissible, and shown exactly
 * once per reader per business. "Once" is decided the moment it first
 * renders, not when it is dismissed — a reader who navigates away rather
 * than clicking a button has still met the concept, and meeting them with
 * the same panel on the next screen would be nagging, which §14 rules out.
 * It stays findable afterwards in the glossary, so nothing is lost by
 * dismissing it.
 *
 * Never a modal, never a tour, never a step in a sequence. It is a panel in
 * the page; everything behind it stays usable while it is on screen.
 *
 * States (§6.4): `default` and `hover`/`focus-visible`/`active` on its two
 * controls, all inherited from `Button` and the link. There is no `loading`
 * or `error` state — the copy is static and local, so there is nothing to
 * wait for and nothing to fail. `empty` is the whole component rendering
 * nothing once seen. `read-only` does not apply.
 */

export interface FirstRunExplanationProps {
  /** A key from `first-run-content.ts`. */
  note: string;
  /** Override the per-reader scope. Normally comes from the learning
   * context, which the mode/auth wiring supplies. */
  scopeId?: string;
  className?: string;
}

export function FirstRunExplanation({ note, scopeId, className }: FirstRunExplanationProps) {
  const { scopeId: contextScopeId } = useLearningContext();
  const scope = scopeId ?? contextScopeId ?? 'shared';
  const content = firstRunNote(note);
  const titleId = useId();

  // Read once, on the first render, BEFORE the effect below writes. Any
  // later render of this same component keeps showing the panel until it is
  // dismissed; a fresh mount will not show it at all.
  const [visible, setVisible] = useState(
    () => content !== undefined && !hasSeenFirstRun(scope, note),
  );

  useEffect(() => {
    if (!visible) return;
    markFirstRunSeen(scope, note);
  }, [visible, scope, note]);

  if (!content || !visible) return null;

  return (
    <section
      aria-labelledby={titleId}
      className={cn(
        'relative rounded-lg border border-border bg-muted/40 p-4 text-foreground',
        className,
      )}
    >
      <div className="flex gap-3">
        <Info className="mt-0.5 h-5 w-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <div className="flex flex-col gap-2">
          <h2 id={titleId} className="text-sm font-semibold leading-tight">
            {content.title}
          </h2>
          <p className="text-sm leading-relaxed text-muted-foreground">{content.body}</p>
          <div className="flex flex-wrap items-center gap-3 pt-1">
            <Button size="sm" variant="secondary" onClick={() => setVisible(false)}>
              Got it
            </Button>
            <Link
              to={`/glossary?term=${encodeURIComponent(content.concept)}`}
              className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground"
            >
              Read this again in the glossary
            </Link>
          </div>
        </div>
      </div>
    </section>
  );
}
