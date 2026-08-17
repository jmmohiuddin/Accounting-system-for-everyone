/**
 * Presentation-only money formatting — takes the exact fixed-2dp string the
 * backend already computed (Architecture §31: every monetary value crosses
 * the API boundary as a string, never a float) and turns it into what a
 * reader sees on screen.
 *
 * This performs NO arithmetic on the value — no rounding, no addition, no
 * derived figure. Parsing the string's sign to choose a display treatment is
 * formatting, not accounting (principle A6: the client formats, it never
 * calculates).
 *
 * ── Why the grouping is done by hand rather than by Intl ────────────────
 *
 * `Intl.NumberFormat('en-IN')` produces lakh/crore grouping natively, and it
 * would be the obvious choice — except that it takes a `number`, and these
 * values are `NUMERIC(18,2)` strings. Anything past 2^53 paisa loses
 * precision the moment it becomes a JavaScript number, and a formatter that
 * silently alters a figure on its way to the screen is the exact failure the
 * string-based money contract exists to prevent. The grouping below walks
 * the digits as text, so a value of any length renders exactly as stored.
 */

/** The one place the "cannot be computed" answer is spelled (N-07, FR-164).
 * Never `0`, never `∞`, never `—`, never blank — each of those is a figure a
 * reader will act on. */
export const NOT_MEANINGFUL = 'not meaningful';

/** The one place the taka sign is spelled, so a column header and the figures
 * under it can never disagree about which currency they are in. */
export const CURRENCY_SYMBOL = '৳';

/**
 * Bangladeshi digit grouping (N-04): the last three digits, then groups of
 * two — `21,15,465`, not `2,115,465`. Lakh/crore grouping is what a
 * Bangladeshi reader parses without effort, and Western grouping makes them
 * re-count.
 */
export function groupDigitsBD(whole: string): string {
  if (whole.length <= 3) return whole;
  const lastThree = whole.slice(-3);
  const rest = whole.slice(0, -3);
  const groupedRest = rest.replace(/\B(?=(\d{2})+(?!\d))/g, ',');
  return `${groupedRest},${lastThree}`;
}

/**
 * `"100000.00"` → `"৳ 1,00,000.00"`, and a negative → `"(৳ 1,500.00)"`.
 *
 * **Negatives are parenthesised, never signed (N-03).** This is the
 * convention the source book uses on every statement it presents and the one
 * every accountant reading the output expects. It applies to prose as well
 * as to tables — an error says "৳ 2,300 short", not "-৳ 2,300".
 *
 * For a change or variance column, use `formatSignedMoney` instead: a
 * parenthesised figure there reads as a negative *balance* rather than a
 * decrease, which is the opposite of the intended meaning (N-03a).
 */
export function formatMoney(value: string): string {
  return formatWithSymbol(value, CURRENCY_SYMBOL);
}

/**
 * The same figure with **no currency symbol** — `"100000.00"` → `"1,00,000.00"`,
 * and a negative → `"(1,500.00)"`.
 *
 * N-05: the symbol belongs on a figure in isolation and on a total; it is
 * omitted on the repeated rows of a money column whose header already carries
 * it. Twenty rows of `৳` down a single column is twenty repetitions of a fact
 * the reader established at the header, and it pushes the digits the eye is
 * actually scanning off their own alignment.
 *
 * The rest of N-05 is the caller's judgement and cannot be made here: the
 * symbol is **never** omitted where a figure could be mistaken for a quantity.
 * A column of money beside a column of units keeps its symbol on every row.
 * Use this only where the column header says what the currency is.
 *
 * Grouping (N-04) and the parentheses convention for negatives (N-03) are
 * identical to `formatMoney` — dropping the symbol must not change how the
 * number reads, only how much furniture surrounds it.
 */
export function formatMoneyPlain(value: string): string {
  return formatWithSymbol(value, '');
}

function formatWithSymbol(value: string, symbol: string): string {
  const negative = value.startsWith('-');
  const digits = negative ? value.slice(1) : value;
  const [whole = '0', decimals = '00'] = digits.split('.');
  const prefix = symbol ? `${symbol} ` : '';
  const formatted = `${prefix}${groupDigitsBD(whole)}.${decimals}`;
  return negative ? `(${formatted})` : formatted;
}

/**
 * For a CHANGE or VARIANCE column only (N-03a): explicit `+` and `-` on both
 * directions — `+৳ 82,500.00`, `-৳ 1,33,933.00`.
 *
 * This is the one deliberate exception to N-03's parentheses rule, and the
 * reason is that the two conventions mean different things in the same
 * table: parentheses say "this balance is negative", a signed value says
 * "this figure moved down". Using parentheses in a change column would tell
 * the reader the opposite of what happened.
 */
export function formatSignedMoney(value: string): string {
  const negative = value.startsWith('-');
  const digits = negative ? value.slice(1) : value;
  const [whole = '0', decimals = '00'] = digits.split('.');
  return `${negative ? '-' : '+'}৳ ${groupDigitsBD(whole)}.${decimals}`;
}

/**
 * Percentages to ONE decimal (N-06) — `32.0%`, never `32%`.
 *
 * The decimal is not pedantry: in a column where some values carry one and
 * others do not, the digits stop aligning, which defeats the tabular-numeral
 * rule (N-01) that the whole column depends on.
 *
 * `null` renders as "not meaningful" rather than as a zero, because a
 * percentage that could not be computed and a percentage that is genuinely
 * zero are different facts (N-07).
 */
export function formatPercent(value: string | number | null): string {
  if (value === null) return NOT_MEANINGFUL;
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return NOT_MEANINGFUL;
  return `${n.toFixed(1)}%`;
}

/**
 * A ratio, to one decimal (N-06) — `1.8`, and "not meaningful" where the
 * denominator is zero. FR-164 is explicit that a ratio which cannot be
 * computed must never render as zero, infinity or a blank.
 */
export function formatRatio(value: string | number | null): string {
  if (value === null) return NOT_MEANINGFUL;
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return NOT_MEANINGFUL;
  return n.toFixed(1);
}

/** Maps an already-signed amount string to a TimelineItem `direction` —
 * purely a display classification of a value the backend already signed,
 * never a new financial fact. */
export function directionFromAmount(value: string | null): 'in' | 'out' | 'neutral' {
  if (value === null) return 'neutral';
  if (value.startsWith('-')) return 'out';
  if (Number(value) === 0) return 'neutral';
  return 'in';
}
