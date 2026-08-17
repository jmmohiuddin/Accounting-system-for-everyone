/**
 * The learning layer (PRD M19, FR-180…FR-186; Document 8 §14).
 *
 * Four things, and nothing else:
 *
 *   `TermTooltip`          — tap or hover a term, get two sentences and your
 *                            own figure. Never hover-only (A-05).
 *   `FirstRunExplanation`  — one inline panel, once, where the thing happened.
 *   `HowToReadThis`        — on every report, stating the action to take.
 *   the glossary page      — searchable, both names for every concept (V-02).
 *
 * The seam to the Simple/Accounting mode system is `LearningProvider` —
 * see `learning-context.tsx`. No file in here imports from `src/mode/`.
 */

export { LearningProvider, useLearningContext, useIsSimpleMode } from './learning-context.js';
export type { AppMode, LearningContextValue, TermWording } from './learning-context.js';
export { LearningModeBridge } from './learning-mode-bridge.js';

export { TermTooltip } from './term-tooltip.js';
export type { TermTooltipProps } from './term-tooltip.js';

export { FirstRunExplanation } from './first-run-explanation.js';
export type { FirstRunExplanationProps } from './first-run-explanation.js';

export { HowToReadThis } from './how-to-read-this.js';
export type { HowToReadThisProps } from './how-to-read-this.js';

export {
  GLOSSARY,
  GLOSSARY_CATEGORIES,
  glossaryEntry,
  searchGlossary,
} from './glossary-content.js';
export type { GlossaryCategory, GlossaryEntry, FigureKey } from './glossary-content.js';

export { FIRST_RUN_NOTES, firstRunNote, firstRunNotesForConcept } from './first-run-content.js';
export type { FirstRunNote } from './first-run-content.js';

export { REPORT_GUIDANCE, reportGuidance } from './report-guidance.js';
export type { ReportGuidance } from './report-guidance.js';

export { useTermWording } from './use-term-wording.js';
export type { ResolvedTerm } from './use-term-wording.js';

export { useTermFigure } from './term-figure.js';
export type { TermFigure, TermFigureState } from './term-figure.js';

export {
  forgetFirstRun,
  hasSeenFirstRun,
  markFirstRunSeen,
  firstRunStorageKey,
} from './first-run-storage.js';
