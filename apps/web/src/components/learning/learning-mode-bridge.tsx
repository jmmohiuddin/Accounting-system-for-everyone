import { useCallback, type ReactNode } from 'react';
import { useAuth } from '@/auth';
import { TERMINOLOGY, termInfo, useTerm, type TermKey } from '@/mode';
import { LearningProvider, type TermWording } from './learning-context.js';

/**
 * The one file where the learning layer meets the mode system.
 *
 * Everything else in `components/learning/` talks only to `LearningProvider`
 * (see `learning-context.tsx`) and works standalone with a Simple-mode
 * default. This adapter is what makes the two real systems agree at runtime:
 * it reads the active mode and the §13.2 dictionary from `src/mode/` and
 * hands both down the seam.
 *
 * Keeping the dependency in exactly one file is the point. The learning
 * layer never imports `useMode` or `TERMINOLOGY` anywhere else, so it stays
 * testable without a `ModeProvider`, and the mode system stays free to change
 * its internals with one adapter to update rather than twenty components.
 *
 * Render it inside `ModeProvider` and `AuthProvider` — it reads the founder
 * id only, to scope first-run "seen" state per reader (never their rights).
 */
export function LearningModeBridge({ children }: { children: ReactNode }) {
  const { mode } = useTerm();
  const { founder } = useAuth();

  const wordingFor = useCallback(
    (conceptKey: string): TermWording | undefined => {
      if (!(conceptKey in TERMINOLOGY)) return undefined;
      const info = termInfo(conceptKey as TermKey, mode);
      return { simple: info.simple, accounting: info.accounting };
    },
    [mode],
  );

  return (
    <LearningProvider
      mode={mode === 'SIMPLE' ? 'simple' : 'accounting'}
      wordingFor={wordingFor}
      scopeId={founder?.id ?? 'anonymous'}
    >
      {children}
    </LearningProvider>
  );
}
