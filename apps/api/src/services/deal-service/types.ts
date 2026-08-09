import type { Deal, DealStatus } from '@prisma/client';

export interface CreateDealInput {
  clientId: string;
  title: string;
  description?: string;
  totalValue: string;
  /** Defaults to today. */
  startDate?: Date;
  expectedDeliveryDate?: Date;
  paymentTerms?: string;
  deliverables?: string;
  includedFeatures?: string;
  notes?: string;
  createdByFounderId: string;
}

/** `status` here is restricted by the SERVICE to DRAFT/ACTIVE/CANCELLED —
 * moving to COMPLETED only ever happens through `markCompleted`, the one
 * place `completedAt` is written (mirrors Asset's own update/
 * markDisposed split). */
export interface UpdateDealInput {
  title?: string;
  description?: string;
  totalValue?: string;
  startDate?: Date;
  expectedDeliveryDate?: Date;
  paymentTerms?: string;
  deliverables?: string;
  includedFeatures?: string;
  notes?: string;
  status?: Extract<DealStatus, 'DRAFT' | 'ACTIVE' | 'CANCELLED'>;
}

export interface DealListFilter {
  includeArchived?: boolean;
  clientId?: string;
  status?: DealStatus;
}

/**
 * Deal (Client Management & Business Operations, founder decisions
 * 2026-07-31/2026-08-09). "One Client -> Many Deals -> Many Invoices" — a
 * Deal never posts to the ledger itself, only its Invoices' Receipts do,
 * so this is plain CRUD, no unit of work (unlike Asset/Subscription/
 * Office Expense).
 */
export interface DealService {
  createDeal(input: CreateDealInput): Promise<Deal>;
  listDeals(filter?: DealListFilter): Promise<Deal[]>;
  /** Throws NotFoundError when no such Deal exists. */
  getDeal(id: string): Promise<Deal>;
  updateDeal(id: string, input: UpdateDealInput): Promise<Deal>;
  /** Sets status to COMPLETED and stamps completedAt — the only place
   * either happens. */
  markCompleted(id: string): Promise<Deal>;
  archiveDeal(id: string): Promise<void>;
}
