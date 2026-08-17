import * as React from 'react';
import { cn } from '@/lib/utils';
import {
  formatMoney,
  formatMoneyParts,
  formatMoneyPlain,
  NOT_MEANINGFUL,
} from '@/lib/format-money';

/**
 * Figure — a money value set as an object rather than printed as a string.
 *
 * ── Why this component exists ───────────────────────────────────────────
 *
 * The most characteristic thing this product will ever put on a screen is a
 * number, and this one is not a generic number. It is grouped the
 * Bangladeshi way (`21,15,465`, never `2,115,465`), its negatives sit in
 * parentheses rather than taking a minus sign, its digits are tabular
 * because a column of money that does not align cannot be scanned, and where
 * it cannot be computed it says so in words instead of inventing a zero.
 * Nothing else in the interface is as specific to this product as its
 * figures are, so the figure is where the type is engineered and everything
 * else stays quiet.
 *
 * ── The composition ────────────────────────────────────────────────────
 *
 * A money figure has three parts and they are not equal:
 *
 * - **the mark** (`৳`) is a unit. It says which currency, once, and then it
 *   is furniture. Set at 0.72em and one weight down, it stops competing with
 *   the digits for the same rank while staying at full --foreground — the
 *   subordination is optical, never a contrast reduction, because a dimmed
 *   currency mark is a real character made harder to read to make a layout
 *   look tidier.
 * - **the integer** is the figure. Whatever else happens, this is what the
 *   reader came for and it gets the size and the weight.
 * - **the paisa** are verification. Someone checking a total reads them;
 *   someone answering "can I pay staff on Thursday" does not. At 0.8em they
 *   stay entirely legible and stop taking a third of the figure's visual
 *   width for two digits that are almost always `00`.
 *
 * ── Where the composition applies, which is the discipline ──────────────
 *
 * At `body` size the parts collapse to uniform, on purpose. In a table row
 * at 14px the paisa would land at 11px — smaller than Caption, for no gain,
 * because a right-aligned tabular column already gives the eye the alignment
 * the optical split is trying to create. The treatment earns its place at
 * display and heading size, where a figure is being READ rather than
 * scanned, and nowhere else. Right-aligning every row identically is not the
 * same problem as making one figure the subject of a card.
 *
 * Shrinking the paisa does not break alignment where it is used, because the
 * backend sends exactly two decimal places on every value: every row shrinks
 * the same two characters by the same amount, so a right-aligned column
 * still lines up on the last digit and on the decimal point.
 *
 * ── "not meaningful" (N-07) ────────────────────────────────────────────
 *
 * A figure that cannot be computed renders as the words "not meaningful" —
 * never `0`, never `—`, never blank, each of which is something a reader
 * will act on. Here it keeps the figure's slot and the figure's size, and
 * gives up only the weight: weight is what says "this is a value", and two
 * words are not a value. It is not italic and not shrunk, because both of
 * those read as an apology, and the product is not sorry. It is the answer.
 *
 * ── What this component must never do (C-01) ───────────────────────────
 *
 * There is no prop that colours a figure by its sign, and there will not be
 * one. A loss is a fact, not an error; a business that bought a van is not a
 * business that made a mistake. Every figure here is --foreground, and the
 * meaning comes from the label and the position. This is the one rule in the
 * whole design system that is worth more than any visual it would buy.
 */

export type FigureSize = 'display' | 'heading' | 'body';

export interface FigureProps extends Omit<React.HTMLAttributes<HTMLSpanElement>, 'children'> {
  /**
   * The exact fixed-2dp string the API sent — never a number, and never
   * arithmetic done here (the client formats, it never calculates).
   *
   * `null` is the N-07 case: a figure that genuinely cannot be computed.
   * Passing it is how a caller says so; there is no way to render a blank.
   */
  amount: string | null;
  /**
   * `display` for the one figure a screen is about, `heading` for a card's
   * subject, `body` for a figure in a column. Defaults to `body`, because
   * most figures in this product are in a column and the loud treatment
   * should have to be asked for.
   */
  size?: FigureSize;
  /**
   * N-05: the mark belongs on a figure in isolation and on a total, and is
   * omitted on the repeated rows of a column whose header already carries
   * it. Never omit it where a figure could be mistaken for a quantity.
   */
  showCurrency?: boolean;
}

/** Size, weight and the optical split, as one set per role (§4.1). */
const SIZES: Record<FigureSize, { text: string; weight: string; mark: string; paisa: string }> = {
  // Display and Heading both take the optical treatment. `text-3xl` /
  // `text-2xl` carry their own tracking from the scale in
  // tailwind.config.cjs, so nothing is spelled twice here.
  display: {
    text: 'text-3xl',
    weight: 'font-semibold',
    mark: 'text-[0.72em] font-medium',
    paisa: 'text-[0.8em]',
  },
  heading: {
    text: 'text-2xl',
    weight: 'font-semibold',
    mark: 'text-[0.74em] font-medium',
    paisa: 'text-[0.82em]',
  },
  // Uniform. See the header: at 14px the split costs legibility and buys
  // an alignment the column already has.
  body: {
    text: 'text-sm',
    weight: 'font-normal',
    mark: '',
    paisa: '',
  },
};

export const Figure = React.forwardRef<HTMLSpanElement, FigureProps>(
  ({ amount, size = 'body', showCurrency = true, className, ...props }, ref) => {
    const scale = SIZES[size];

    if (amount === null) {
      return (
        <span
          ref={ref}
          // Holds the size, gives up the weight. Not italic, not smaller.
          className={cn(scale.text, 'font-normal text-muted-foreground', className)}
          {...props}
        >
          {NOT_MEANINGFUL}
        </span>
      );
    }

    // Body size is uniform, so it emits no spans at all — not spans whose
    // classes happen to be empty. The optical split is the only reason the
    // figure is ever taken apart, and a column of forty rows should not each
    // carry three elements to express a decision that was "leave it alone".
    // It also makes this a drop-in for any call site currently rendering
    // `formatMoney(...)` as text: same characters, same single node.
    if (size === 'body') {
      return (
        <span
          ref={ref}
          className={cn(scale.text, scale.weight, 'tabular-nums lining-nums', className)}
          {...props}
        >
          {showCurrency ? formatMoney(amount) : formatMoneyPlain(amount)}
        </span>
      );
    }

    const parts = formatMoneyParts(amount, { symbol: showCurrency });

    return (
      <span
        ref={ref}
        className={cn(
          scale.text,
          scale.weight,
          // N-01. `lining-nums` alongside `tabular-nums` because a handful of
          // system faces default to old-style figures, whose descending 3, 4,
          // 7 and 9 destroy the alignment of a money column on exactly the
          // devices least likely to be tested on.
          'tabular-nums lining-nums',
          className,
        )}
        {...props}
      >
        {/* N-03: the parentheses ARE the sign, at full size and full
            weight. An accountant reads them as the sign, so they are not
            allowed to become quieter than the digits they qualify. */}
        {parts.negative && '('}
        {parts.symbol && (
          // The trailing space lives INSIDE the mark's span so it is set at
          // the mark's size — that is where the optical air between mark and
          // digits comes from. It is a real U+0020, so a screen reader still
          // hears "৳ 21,15,465.00", identical to `formatMoney`.
          <span className={scale.mark || undefined}>{`${parts.symbol} `}</span>
        )}
        {parts.integer}
        <span className={scale.paisa || undefined}>.{parts.decimals}</span>
        {parts.negative && ')'}
      </span>
    );
  },
);
Figure.displayName = 'Figure';
