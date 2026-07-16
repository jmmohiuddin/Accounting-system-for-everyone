import type { Prisma } from '@prisma/client';
import type { MoneyAccountBalance } from '../balance-engine/types.js';

export interface MoneySnapshot {
  moneyLocations: MoneyAccountBalance[];
  totalLiquid: Prisma.Decimal;
  /** GL balance of account 1500 (Fixed Assets) — Phase 1A has no
   * dedicated Asset Register table yet (Architecture §13 is Phase 2), so
   * this is the ledger-level total only, not a per-asset breakdown. */
  totalAssets: Prisma.Decimal;
  /** BR-18: liquid + assets = total recorded net worth. */
  totalNetWorth: Prisma.Decimal;
}

export interface RunwayFigure {
  liquidBalance: Prisma.Decimal;
  avgMonthlyExpense: Prisma.Decimal;
  /** CF-02: liquid ÷ avg monthly expense (trailing N months). Null when
   * average expense is zero — "infinite runway" isn't a meaningful Decimal
   * value, so this is left for the caller to render as a dash/"N/A",
   * never as a manufactured huge number. */
  runwayMonths: Prisma.Decimal | null;
}

/**
 * Derived financial figures built entirely on top of Balance Engine — never
 * recomputes a balance itself (Development Specification: "never duplicate
 * balance calculation"). Phase 1A scope only: Money Snapshot (BR-18, CF-01)
 * and Runway (CF-02). Everything else in Architecture §11/§18 (forward
 * cash-flow view, Financial Health Score) needs Phase 2+ tables
 * (Client/Vendor Due, Budgets) that don't exist yet.
 */
export interface FinancialCalculationService {
  getMoneySnapshot(): Promise<MoneySnapshot>;
  getRunway(trailingMonths?: number): Promise<RunwayFigure>;
}
