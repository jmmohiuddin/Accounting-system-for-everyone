import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';
import { DEFAULT_BUSINESS_ID } from './mode-context.js';

/**
 * The App Header's period selector (Document 8 §6.3).
 *
 * ── Why it lives beside the mode preference ────────────────────────────
 *
 * It is the other thing the header carries that is a *per-user, per-device,
 * per-business presentation preference* and nothing else: it changes which
 * slice of the same books a screen shows, never what the books say. So it
 * gets the same storage-key rule as mode (M-01 + M-06 — user id and
 * business id both in the key, `localStorage` supplying the per-device
 * half), and putting it anywhere else would mean maintaining that rule in
 * two places.
 *
 * ── What it does and does not do today ─────────────────────────────────
 *
 * This module owns the *choice* and its persistence, and exposes the chosen
 * range as two ISO dates. It does not reach into any query: no screen reads
 * it yet, because every report page owns its own date controls and moving
 * them onto this context is that page's change, not the shell's. `range`
 * exists so that adoption is a one-line `const { range } = useAppPeriod()`
 * rather than a re-derivation of "what does 'this quarter' mean" on each
 * screen — which is exactly how two screens end up disagreeing about the
 * same word.
 *
 * ── Vocabulary ─────────────────────────────────────────────────────────
 *
 * Every label is the same in both modes and none is a Tier 1 term. A period
 * is one of the few concepts §13.2 does not translate: "this month" is
 * already what both readers call it, and §13.3 warns that paraphrasing a
 * word that was already clear makes things worse, not better.
 */
export const APP_PERIODS = [
  'THIS_MONTH',
  'LAST_MONTH',
  'THIS_QUARTER',
  'THIS_YEAR',
  'ALL_TIME',
] as const;

export type AppPeriod = (typeof APP_PERIODS)[number];

export const APP_PERIOD_LABELS: Record<AppPeriod, string> = {
  THIS_MONTH: 'This month',
  LAST_MONTH: 'Last month',
  THIS_QUARTER: 'This quarter',
  THIS_YEAR: 'This year',
  ALL_TIME: 'All time',
};

/**
 * The month you are in is the one you are recording into, so it is the one
 * the header opens on.
 */
export const DEFAULT_APP_PERIOD: AppPeriod = 'THIS_MONTH';

const ANONYMOUS_USER_ID = 'anonymous';

/** Mirrors `modeStorageKey` deliberately — same two-part rule, same reasons. */
export function periodStorageKey(businessId: string, userId: string | null | undefined): string {
  return `nfos.period:${businessId}:${userId || ANONYMOUS_USER_ID}`;
}

function isAppPeriod(value: unknown): value is AppPeriod {
  return APP_PERIODS.includes(value as AppPeriod);
}

export function loadStoredPeriod(storageKey: string): AppPeriod {
  try {
    const stored = localStorage.getItem(storageKey);
    if (isAppPeriod(stored)) return stored;
  } catch {
    // Storage unavailable (private mode, quota) — the default applies.
  }
  return DEFAULT_APP_PERIOD;
}

export interface AppPeriodRange {
  /** Inclusive ISO date, or `null` for "no lower bound" (All time). */
  from: string | null;
  /** Inclusive ISO date. */
  to: string;
}

function iso(year: number, monthIndex: number, day: number): string {
  const month = String(monthIndex + 1).padStart(2, '0');
  return `${year}-${month}-${String(day).padStart(2, '0')}`;
}

function lastDayOfMonth(year: number, monthIndex: number): number {
  // Day 0 of the next month is the last day of this one, leap years included.
  return new Date(year, monthIndex + 1, 0).getDate();
}

/**
 * The one definition of what each period *means*, so two screens cannot
 * disagree about it. `today` is a parameter rather than a `new Date()` call
 * inside, because a boundary bug here (the 1st of a month, the 31st of
 * December) is only findable if the test can choose the day.
 */
export function periodRange(period: AppPeriod, today: Date): AppPeriodRange {
  const year = today.getFullYear();
  const month = today.getMonth();
  const day = today.getDate();
  const todayIso = iso(year, month, day);

  switch (period) {
    case 'THIS_MONTH':
      return { from: iso(year, month, 1), to: todayIso };
    case 'LAST_MONTH': {
      const lastMonth = month === 0 ? 11 : month - 1;
      const lastMonthYear = month === 0 ? year - 1 : year;
      return {
        from: iso(lastMonthYear, lastMonth, 1),
        // A finished month ends on its own last day, not on today.
        to: iso(lastMonthYear, lastMonth, lastDayOfMonth(lastMonthYear, lastMonth)),
      };
    }
    case 'THIS_QUARTER': {
      const quarterStart = Math.floor(month / 3) * 3;
      return { from: iso(year, quarterStart, 1), to: todayIso };
    }
    case 'THIS_YEAR':
      return { from: iso(year, 0, 1), to: todayIso };
    case 'ALL_TIME':
      return { from: null, to: todayIso };
  }
}

export interface AppPeriodContextValue {
  period: AppPeriod;
  setPeriod: (period: AppPeriod) => void;
  /** The chosen period resolved against today, ready for a query. */
  range: AppPeriodRange;
}

const AppPeriodContext = createContext<AppPeriodContextValue | null>(null);

export interface AppPeriodProviderProps {
  children: ReactNode;
  userId?: string | null;
  businessId?: string;
  /** Test/story seam: force an initial period instead of reading storage. */
  initialPeriod?: AppPeriod;
  /** Test seam: pin "now" so a range assertion is not date-dependent. */
  now?: Date;
}

export function AppPeriodProvider({
  children,
  userId = null,
  businessId = DEFAULT_BUSINESS_ID,
  initialPeriod,
  now,
}: AppPeriodProviderProps) {
  const storageKey = periodStorageKey(businessId, userId);
  const [period, setPeriodState] = useState<AppPeriod>(
    () => initialPeriod ?? loadStoredPeriod(storageKey),
  );

  const setPeriod = useCallback(
    (next: AppPeriod) => {
      setPeriodState(next);
      try {
        localStorage.setItem(storageKey, next);
      } catch {
        // Best effort, same as mode: a preference that does not survive a
        // reload is a small loss; a crash on a storage-disabled browser is
        // not acceptable.
      }
    },
    [storageKey],
  );

  const value = useMemo<AppPeriodContextValue>(
    () => ({ period, setPeriod, range: periodRange(period, now ?? new Date()) }),
    [period, setPeriod, now],
  );

  return <AppPeriodContext.Provider value={value}>{children}</AppPeriodContext.Provider>;
}

/**
 * Falls back to the default rather than throwing, unlike `useMode()`.
 *
 * The difference is deliberate: mode changes what words a screen may use,
 * so a screen rendered outside the provider is a bug that must be loud. A
 * period is a filter — a screen rendered outside the provider (a print
 * view, a test harness, an embedded card) showing the current month is a
 * correct thing to show, not a broken one.
 */
export function useAppPeriod(): AppPeriodContextValue {
  const context = useContext(AppPeriodContext);
  if (context) return context;
  return {
    period: DEFAULT_APP_PERIOD,
    setPeriod: () => {},
    range: periodRange(DEFAULT_APP_PERIOD, new Date()),
  };
}
