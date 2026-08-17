import { useCallback, useMemo } from 'react';
import { useMode, type Mode } from './mode-context.js';
import { term, termInfo, type TermInfo, type TermKey } from './terminology.js';

export interface UseTermResult {
  mode: Mode;
  /** The wording for this concept in the active mode (§13.2). */
  t: (key: TermKey) => string;
  /**
   * Both labels plus the concept key — the **V-02 seam**. The learning layer
   * needs the Accounting term while the user is in Simple mode so it can
   * offer it on tap; it takes it from here rather than from the DOM, because
   * V-01b requires the Accounting wording to be genuinely absent from the
   * Simple-mode markup.
   */
  info: (key: TermKey) => TermInfo;
}

/**
 * The only sanctioned way for a screen to choose between Simple and
 * Accounting wording.
 *
 * The alternative — every screen writing its own
 * `mode === 'SIMPLE' ? 'Left after cost' : 'Gross profit'` — is how the
 * dictionary stops being applied: the conditionals scatter, half of them are
 * written from memory, and no reviewer can tell which screens are covered.
 * One helper over one table means the dictionary is auditable in one place.
 *
 * §13.3 still applies to how it is *used*: this is for concepts in the
 * dictionary, not a mechanical translator to run over every sentence in the
 * product. Where the standard term is genuinely clearer, a screen should
 * write the sentence it means rather than contort one out of the table.
 */
export function useTerm(): UseTermResult {
  const { mode } = useMode();

  const t = useCallback((key: TermKey) => term(key, mode), [mode]);
  const info = useCallback((key: TermKey) => termInfo(key, mode), [mode]);

  return useMemo(() => ({ mode, t, info }), [mode, t, info]);
}
