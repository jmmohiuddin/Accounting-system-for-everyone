import type { Asset } from '@prisma/client';
import type { AssetDto } from '@nfos/shared';
import { toIsoString, toMoneyString } from './common.js';

export function toAssetDto(asset: Asset): AssetDto {
  return {
    id: asset.id,
    name: asset.name,
    category: asset.category,
    status: asset.status,
    purchaseDate: toIsoString(asset.purchaseDate),
    cost: toMoneyString(asset.cost),
    notes: asset.notes,
    acquisitionJournalEntryId: asset.acquisitionJournalEntryId,
    createdByFounderId: asset.createdByFounderId,
    disposalJournalEntryId: asset.disposalJournalEntryId,
    disposalProceeds: asset.disposalProceeds ? toMoneyString(asset.disposalProceeds) : null,
    disposedAt: asset.disposedAt ? toIsoString(asset.disposedAt) : null,
    disposedByFounderId: asset.disposedByFounderId,
    archivedAt: asset.archivedAt ? toIsoString(asset.archivedAt) : null,
    createdAt: toIsoString(asset.createdAt),
  };
}
