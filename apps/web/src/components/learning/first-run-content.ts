/**
 * First-run explanations (FR-183, Document 8 §14).
 *
 * Shown the first time a reader meets a concept, inline, once, and never
 * again. Rule D5: the explanation appears at the point of consequence — on
 * the screen where the thing just happened — not in a manual and not in an
 * onboarding tour. §14: explain once, then get out of the way.
 *
 * Same three rules as the glossary apply to every word here: original
 * writing (FR-186), no Tier 1 vocabulary (V-01), §13.1 voice. Nothing
 * congratulates the reader; recording a sale is a normal act, not an
 * achievement.
 */

export interface FirstRunNote {
  /** Stable id — this is what gets stored as "seen". Never renamed. */
  key: string;
  /** The glossary entry this belongs to, so it stays findable afterwards. */
  concept: string;
  /** A statement of what just happened, not a heading like "Did you know". */
  title: string;
  /** Two to four sentences. */
  body: string;
}

export const FIRST_RUN_NOTES: readonly FirstRunNote[] = [
  {
    key: 'first-sale-on-terms',
    concept: 'accountsReceivable',
    title: 'You have recorded a sale that has not been paid yet',
    body: 'The sale counts from today, because today is when you did the work. The amount now sits under money owed to you until the payment arrives, so your profit has gone up while the cash in your account has not. It clears itself the moment you record the payment against it.',
  },
  {
    key: 'first-advance-received',
    concept: 'deferredRevenue',
    title: 'This money is not earned yet',
    body: 'Your customer has paid before you delivered, so the money is in your account while the work is still owed to them. Until you deliver, it counts as something you owe rather than as income for this month. When the work is done, record it and the amount moves across into your sales.',
  },
  {
    key: 'first-equipment-purchase',
    concept: 'depreciation',
    title: 'This cost is spread over the years you will use it',
    body: 'Equipment that lasts for years is not charged to the one month you bought it. A share of the cost is charged to each month it serves, so a single large purchase does not wreck one month and quietly flatter every month after. What you paid stays under what you own, and the part already charged is subtracted from it as time passes.',
  },
  {
    key: 'first-bill-recorded',
    concept: 'accountsPayable',
    title: 'The cost counts now, the payment comes later',
    body: 'You have accepted a bill you have not paid, so the cost belongs to this month while the money is still with you. The amount sits under money you owe until you pay it. Paying it later moves money out of your account but does not change your profit a second time.',
  },
  {
    key: 'first-month-close',
    concept: 'periodClose',
    title: 'Closing a month stops its figures moving',
    body: 'Once a month is closed, nothing new can be dated into it, so a report you ran last week still says the same thing today. Anything missed is put right with a new dated correction rather than by changing what is already there. You can still read everything in a closed month; you can no longer rewrite it.',
  },
] as const;

const BY_KEY = new Map(FIRST_RUN_NOTES.map((note) => [note.key, note]));

export function firstRunNote(key: string): FirstRunNote | undefined {
  return BY_KEY.get(key);
}

/** Every first-run note written for one concept — the glossary shows them
 * under the entry, which is how FR-183's "findable afterwards" is met. */
export function firstRunNotesForConcept(concept: string): FirstRunNote[] {
  return FIRST_RUN_NOTES.filter((note) => note.concept === concept);
}
