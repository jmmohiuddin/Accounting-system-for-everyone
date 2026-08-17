import { createContext, useContext, useMemo, type ReactNode } from 'react';

/**
 * The seam between the learning layer and the Simple/Accounting mode system.
 *
 * The mode system (`src/mode/**`) is built separately and may not exist when
 * the learning layer is compiled. So the learning layer does not import it.
 * It declares the *narrowest possible* thing it needs — which mode we are in,
 * optionally where a concept's two names come from, and who the reader is —
 * and reads it from one context with a working default.
 *
 * Wiring it later is one element, at whatever level owns the mode state:
 *
 *   <LearningProvider mode={mode} scopeId={founder.id} wordingFor={termFor}>
 *     …the app…
 *   </LearningProvider>
 *
 * Until that happens the default below applies: Simple mode, the learning
 * layer's own wording, and a shared first-run scope. Nothing breaks, nothing
 * is stubbed out, and no learning component ever imports from `src/mode/`.
 */

/** The two modes. There is no third (Document 8 §2.1). */
export type AppMode = 'simple' | 'accounting';

/** A concept's two names — the same thing said two ways (§13.2). */
export interface TermWording {
  simple: string;
  accounting: string;
}

export interface LearningContextValue {
  mode: AppMode;
  /**
   * Optional override for a concept's wording, so the mode system stays the
   * single source of truth for terminology once it exists. Returning
   * `undefined` for a key falls back to the learning layer's own dictionary,
   * which means the mode system only has to know about the concepts it
   * actually owns.
   */
  wordingFor?: (conceptKey: string) => TermWording | undefined;
  /**
   * Who is reading, for first-run "seen" state. In practice the founder id
   * plus, once more than one business exists, its id — first-run explanations
   * are per user *and* per business, never global to the browser.
   */
  scopeId?: string;
}

const DEFAULT_VALUE: LearningContextValue = { mode: 'simple' };

const LearningContext = createContext<LearningContextValue>(DEFAULT_VALUE);

export function LearningProvider({
  children,
  mode,
  wordingFor,
  scopeId,
}: LearningContextValue & { children: ReactNode }) {
  const value = useMemo<LearningContextValue>(
    () => ({ mode, wordingFor, scopeId }),
    [mode, wordingFor, scopeId],
  );
  return <LearningContext.Provider value={value}>{children}</LearningContext.Provider>;
}

export function useLearningContext(): LearningContextValue {
  return useContext(LearningContext);
}

/** `true` while the reader is in Simple mode — the mode in which no Tier 1
 * term may appear in body copy (V-01). */
export function useIsSimpleMode(): boolean {
  return useLearningContext().mode === 'simple';
}
