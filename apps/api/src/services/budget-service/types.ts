import type { Account, Budget } from '@prisma/client';
import type { Prisma } from '@prisma/client';
import type { BudgetStatus } from '@nfos/shared';

export interface CreateBudgetInput {
  categoryAccountCode: string;
  /** Always the 1st of the target month -- normalized by the route. */
  month: Date;
  amount: string;
  createdByFounderId: string;
}

export interface UpdateBudgetInput {
  amount: string;
}

export interface BudgetListFilter {
  includeArchived?: boolean;
  /** The 1st of a specific month -- omit to list every month. */
  month?: Date;
}

/** A Budget row with its live-computed figures attached — the shape every
 * BudgetService read returns. `used`/`remaining`/`usedPercentage`/`status`
 * are never persisted (DU-02-style "always derived live" convention);
 * they're recomputed on every single read via
 * `BalanceEngine.getAccountMovementForPeriod`, the same primitive the
 * Profit & Loss Report already uses for period movement. */
export interface BudgetWithFigures {
  budget: Budget;
  categoryAccount: Account;
  used: Prisma.Decimal;
  remaining: Prisma.Decimal;
  usedPercentage: number;
  status: BudgetStatus;
}

/**
 * Budget (Architecture §16, founder decision 2026-08-10). One row per
 * EXPENSE category per calendar month -- no recurring/auto-copy-forward/
 * templates. Never posts to the ledger, never blocks a posting (EX-07:
 * "nudge, don't block") -- plain CRUD, no unit of work (mirrors
 * DealService, the closest precedent: a metadata-only aggregate that
 * never touches the ledger itself).
 */
export interface BudgetService {
  createBudget(input: CreateBudgetInput): Promise<BudgetWithFigures>;
  listBudgets(filter?: BudgetListFilter): Promise<BudgetWithFigures[]>;
  /** Throws NotFoundError when no such Budget exists. */
  getBudget(id: string): Promise<BudgetWithFigures>;
  updateBudget(id: string, input: UpdateBudgetInput): Promise<BudgetWithFigures>;
  archiveBudget(id: string): Promise<void>;
}
