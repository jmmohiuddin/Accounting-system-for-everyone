import type { IsoDateString, MoneyString } from '../common.js';
import type { DealStatus } from '../enums.js';

/** Deal (Client Management & Business Operations, founder decisions
 * 2026-07-31/2026-08-09). "One Client -> Many Deals -> Many Invoices" —
 * Deal is the business agreement/project; Invoice remains the billing
 * document under it. Deliverables/included features/payment terms are
 * plain free-text fields, not a structured child shape — see
 * schema.prisma's own Deal comment for why. */

export interface DealDto {
  id: string;
  clientId: string;
  title: string;
  description: string | null;
  totalValue: MoneyString;
  startDate: IsoDateString;
  expectedDeliveryDate: IsoDateString | null;
  paymentTerms: string | null;
  deliverables: string | null;
  includedFeatures: string | null;
  notes: string | null;
  status: DealStatus;
  createdByFounderId: string;
  completedAt: IsoDateString | null;
  archivedAt: IsoDateString | null;
  createdAt: IsoDateString;
}

export interface CreateDealInputDto {
  clientId: string;
  title: string;
  description?: string;
  totalValue: string;
  /** YYYY-MM-DD; defaults to today. */
  startDate?: string;
  expectedDeliveryDate?: string;
  paymentTerms?: string;
  deliverables?: string;
  includedFeatures?: string;
  notes?: string;
}

/** `status` here is restricted to DRAFT/ACTIVE/CANCELLED — moving to
 * COMPLETED only ever happens via the dedicated markCompleted action. */
export interface UpdateDealInputDto {
  title?: string;
  description?: string;
  totalValue?: string;
  startDate?: string;
  expectedDeliveryDate?: string;
  paymentTerms?: string;
  deliverables?: string;
  includedFeatures?: string;
  notes?: string;
  status?: Extract<DealStatus, 'DRAFT' | 'ACTIVE' | 'CANCELLED'>;
}
