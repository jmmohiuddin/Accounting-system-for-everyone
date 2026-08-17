import { type ElementType } from 'react';
import { useTerm } from './use-term.js';
import { type TermKey } from './terminology.js';

export interface TermProps {
  /** A key from the §13.2 dictionary. */
  concept: TermKey;
  /** Rendered element — `span` by default, so it is inline and unopinionated. */
  as?: ElementType;
  className?: string;
}

/**
 * One dictionary term, rendered in the active mode.
 *
 * **This is the learning layer's anchor (V-02), not the learning layer.**
 * Every rendered term carries `data-term="<conceptKey>"`, which is the seam
 * the learning-layer module hooks: it can query for `[data-term]`, attach its
 * popover, and resolve the *other* mode's wording with
 * `termInfo(concept, 'ACCOUNTING')` — from the dictionary, in JavaScript, at
 * the moment the user asks for it.
 *
 * What this component deliberately does **not** do is stamp the Accounting
 * wording into an attribute so the popover can read it off the element. That
 * would put "Journal entry" into the Simple-mode DOM, which is exactly what
 * V-01b forbids: hidden-but-present text is still copied, still printed and
 * still announced. The key is a stable identifier, not vocabulary.
 *
 * No popover, no tooltip and no hover behaviour are built here — that module
 * is owned elsewhere, and §6.3's Tooltip/Popover primitive does not exist
 * yet. Until it does, this renders exactly the word and nothing else, which
 * is also its `default` state and its `read-only` state (§6.4); it has no
 * interactive states of its own to specify.
 */
export function Term({ concept, as: Component = 'span', className }: TermProps) {
  const { t } = useTerm();
  return (
    <Component data-term={concept} className={className}>
      {t(concept)}
    </Component>
  );
}
