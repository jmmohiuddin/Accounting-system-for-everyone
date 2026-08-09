import type { Deal } from '@prisma/client';
import type { DealDto } from '@nfos/shared';
import { toIsoString, toMoneyString } from './common.js';

export function toDealDto(deal: Deal): DealDto {
  return {
    id: deal.id,
    clientId: deal.clientId,
    title: deal.title,
    description: deal.description,
    totalValue: toMoneyString(deal.totalValue),
    startDate: toIsoString(deal.startDate),
    expectedDeliveryDate: deal.expectedDeliveryDate ? toIsoString(deal.expectedDeliveryDate) : null,
    paymentTerms: deal.paymentTerms,
    deliverables: deal.deliverables,
    includedFeatures: deal.includedFeatures,
    notes: deal.notes,
    status: deal.status,
    createdByFounderId: deal.createdByFounderId,
    completedAt: deal.completedAt ? toIsoString(deal.completedAt) : null,
    archivedAt: deal.archivedAt ? toIsoString(deal.archivedAt) : null,
    createdAt: toIsoString(deal.createdAt),
  };
}
