import type { ExplainedSentenceDto } from '@nfos/shared';
import { formatMoney } from '@/lib/format-money.js';
import { cn } from '@/lib/utils';

/**
 * One backend-written sentence, with its figure dropped into place.
 *
 * The API sends the words and the number separately — the text carries a
 * single `{amount}` slot and the figure travels beside it as the same
 * fixed-2dp string every other money field uses. This component does the
 * one thing the client is allowed to do with a financial value
 * (implementation rule A6): format it. It never sums, rounds, derives or
 * rewords anything; delete `formatMoney` from the line below and the
 * sentence still says exactly what the ledger said, just less prettily.
 *
 * Splitting rather than concatenating is what lets the figure carry
 * `tabular-nums` (Design System §Typography — monetary figures always do,
 * so amounts line up down a list of these).
 */

/** Must match `AMOUNT_TOKEN` in the API's entry-explanation phrasing. */
const AMOUNT_SLOT = '{amount}';

export interface ExplainedSentenceProps {
  sentence: ExplainedSentenceDto;
  className?: string;
  /** Extra classes for the figure itself — e.g. to make it the loudest
   * thing in a headline. `tabular-nums` is always applied regardless. */
  amountClassName?: string;
}

export function ExplainedSentence({
  sentence,
  className,
  amountClassName,
}: ExplainedSentenceProps) {
  const { text, amount } = sentence;

  // A sentence with no figure — a note, a caution — is just words.
  if (amount === null || !text.includes(AMOUNT_SLOT)) {
    return <span className={className}>{text}</span>;
  }

  const slot = text.indexOf(AMOUNT_SLOT);
  const before = text.slice(0, slot);
  const after = text.slice(slot + AMOUNT_SLOT.length);

  return (
    <span className={className}>
      {before}
      <span className={cn('tabular-nums', amountClassName)}>{formatMoney(amount)}</span>
      {after}
    </span>
  );
}
