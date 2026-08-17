import { glossaryEntry, type GlossaryEntry } from './glossary-content.js';
import { useLearningContext, type AppMode } from './learning-context.js';

export interface ResolvedTerm {
  entry: GlossaryEntry | undefined;
  /** Simple Business Mode wording (§13.2, Simple column). */
  simple: string;
  /** Accounting Mode wording (§13.2, Accounting column). Available in BOTH
   * modes — V-02 is explicit that hiding the vocabulary is the one thing
   * Simple mode must not do. */
  accounting: string;
  /** What the trigger itself reads, for the mode we are in. */
  label: string;
  /** The other name, for the secondary line inside the panel. */
  otherLabel: string;
  mode: AppMode;
}

/**
 * One concept's two names, resolved for the current mode.
 *
 * The mode system may override wording for any concept it owns
 * (`LearningContextValue.wordingFor`); anything it does not answer for falls
 * back to the glossary's own dictionary. That is what lets the two layers
 * ship independently without either one stubbing the other out.
 */
export function useTermWording(conceptKey: string): ResolvedTerm {
  const { mode, wordingFor } = useLearningContext();
  const entry = glossaryEntry(conceptKey);
  const override = wordingFor?.(conceptKey);

  const simple = override?.simple ?? entry?.simpleTerm ?? conceptKey;
  const accounting = override?.accounting ?? entry?.accountingTerm ?? simple;

  return {
    entry,
    simple,
    accounting,
    label: mode === 'simple' ? simple : accounting,
    otherLabel: mode === 'simple' ? accounting : simple,
    mode,
  };
}
