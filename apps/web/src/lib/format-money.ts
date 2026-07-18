/**
 * Presentation-only money formatting — takes the exact fixed-2dp string the
 * backend already computed (Architecture §31: every monetary value crosses
 * the API boundary as a string, never a float) and turns it into what a
 * founder reads on screen: a Taka symbol, thousands separators, an
 * explicit sign where useful. This performs NO arithmetic on the value —
 * no rounding, no addition, no derived figure. Parsing the string's sign
 * to pick a display color/prefix is formatting, not accounting (Phase 2
 * rule: "the frontend must never perform accounting calculations" —
 * nothing here computes a balance, total, or any figure that didn't
 * already exist in the API response).
 */

/** "100000.00" -> "৳100,000.00". Leaves the sign (if any) before the
 * symbol, matching how a founder reads a negative figure: "-৳1,500.00". */
export function formatMoney(value: string): string {
  const negative = value.startsWith('-');
  const digits = negative ? value.slice(1) : value;
  const [whole = '0', decimals = '00'] = digits.split('.');
  const withThousands = whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${negative ? '-' : ''}৳${withThousands}.${decimals}`;
}

/** For a Timeline-style signed headline amount: an explicit "+"/"-" prefix
 * ahead of the Taka symbol, since money-in vs money-out is the entire
 * point of that display (Architecture §27.1's worked example format). */
export function formatSignedMoney(value: string): string {
  if (value.startsWith('-')) {
    return formatMoney(value);
  }
  return `+${formatMoney(value)}`;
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
