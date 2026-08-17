import type { Asset, AssetCategory, DepreciationSchedule } from '@prisma/client';
import type {
  AssetCategoryDto,
  AssetDto,
  AssetScheduleDto,
  AssetScheduleFiguresDto,
  AssetScheduleReportDto,
  DepreciationScheduleRowDto,
  DisposalPreviewDto,
  PostDepreciationResultDto,
} from '@nfos/shared';
import type {
  AssetScheduleFigures,
  AssetScheduleReport,
  AssetWithSchedule,
  DisposalPreview,
  PostDepreciationResult,
} from '../services/depreciation-service/types.js';
import { toIsoString, toMoneyString } from './common.js';

/**
 * `categoryName` is denormalized onto the DTO, so every caller must supply
 * the category. Requiring it rather than accepting an optional one is
 * deliberate: an asset list renders its categories, resolving forty names
 * in the browser would be forty requests, and an optional parameter is how
 * a list ships with every category blank and nobody notices.
 */
export function toAssetDto(asset: Asset, category: AssetCategory): AssetDto {
  return {
    id: asset.id,
    assetNumber: asset.assetNumber,
    name: asset.name,
    description: asset.description,
    assetClass: asset.assetClass,
    categoryId: asset.categoryId,
    categoryName: category.name,
    status: asset.status,
    inUse: asset.inUse,
    purchaseDate: toIsoString(asset.purchaseDate),
    inServiceDate: toIsoString(asset.inServiceDate),
    cost: toMoneyString(asset.cost),
    salvageValue: toMoneyString(asset.salvageValue),
    usefulLifeMonths: asset.usefulLifeMonths,
    legalLifeMonths: asset.legalLifeMonths,
    depreciationMethod: asset.depreciationMethod,
    // NOT `toMoneyString`: this is a count of units (hours, km, pieces)
    // carried at 4dp, and forcing it to 2 would silently truncate the
    // figure the per-unit rate was divided by.
    totalExpectedUnits: asset.totalExpectedUnits?.toString() ?? null,
    assetAccountId: asset.assetAccountId,
    accumulatedAccountId: asset.accumulatedAccountId,
    expenseAccountId: asset.expenseAccountId,
    notes: asset.notes,
    acquisitionJournalEntryId: asset.acquisitionJournalEntryId,
    createdByFounderId: asset.createdByFounderId,
    disposalJournalEntryId: asset.disposalJournalEntryId,
    disposalProceeds: asset.disposalProceeds ? toMoneyString(asset.disposalProceeds) : null,
    disposalDate: asset.disposalDate ? toIsoString(asset.disposalDate) : null,
    disposedAt: asset.disposedAt ? toIsoString(asset.disposedAt) : null,
    disposedByFounderId: asset.disposedByFounderId,
    archivedAt: asset.archivedAt ? toIsoString(asset.archivedAt) : null,
    createdAt: toIsoString(asset.createdAt),
  };
}

export function toAssetCategoryDto(category: AssetCategory): AssetCategoryDto {
  return {
    id: category.id,
    name: category.name,
    assetClass: category.assetClass,
    defaultUsefulLifeMonths: category.defaultUsefulLifeMonths,
    defaultDepreciationMethod: category.defaultDepreciationMethod,
    archivedAt: category.archivedAt ? toIsoString(category.archivedAt) : null,
  };
}

export function toDepreciationScheduleRowDto(
  row: DepreciationSchedule,
): DepreciationScheduleRowDto {
  return {
    id: row.id,
    periodNumber: row.periodNumber,
    periodStart: toIsoString(row.periodStart),
    periodEnd: toIsoString(row.periodEnd),
    openingBookValue: toMoneyString(row.openingBookValue),
    depreciationAmount: toMoneyString(row.depreciationAmount),
    accumulatedDepreciation: toMoneyString(row.accumulatedDepreciation),
    closingBookValue: toMoneyString(row.closingBookValue),
    unitsThisPeriod: row.unitsThisPeriod?.toString() ?? null,
    governingLife: row.governingLife,
    status: row.status,
    journalEntryId: row.journalEntryId,
    postedAt: row.postedAt ? toIsoString(row.postedAt) : null,
  };
}

export function toAssetScheduleDto(
  result: AssetWithSchedule,
  category: AssetCategory,
): AssetScheduleDto {
  return {
    asset: toAssetDto(result.asset, category),
    schedule: result.schedule.map(toDepreciationScheduleRowDto),
    term: result.term,
  };
}

export function toPostDepreciationResultDto(
  result: PostDepreciationResult,
): PostDepreciationResultDto {
  return {
    posted: result.posted.map((p) => ({
      scheduleId: p.scheduleId,
      assetId: p.assetId,
      assetNumber: p.assetNumber,
      assetName: p.assetName,
      periodNumber: p.periodNumber,
      periodEnd: toIsoString(p.periodEnd),
      amount: toMoneyString(p.amount),
      entryId: p.entryId,
      referenceNumber: p.referenceNumber,
      completedAsset: p.completedAsset,
    })),
    skipped: result.skipped.map((s) => ({
      scheduleId: s.scheduleId,
      assetId: s.assetId,
      assetName: s.assetName,
      periodNumber: s.periodNumber,
      periodEnd: toIsoString(s.periodEnd),
      reason: s.reason,
    })),
    failed: result.failed.map((f) => ({
      scheduleId: f.scheduleId,
      assetId: f.assetId,
      assetName: f.assetName,
      periodNumber: f.periodNumber,
      periodEnd: toIsoString(f.periodEnd),
      message: f.message,
    })),
    remaining: result.remaining,
  };
}

export function toDisposalPreviewDto(preview: DisposalPreview): DisposalPreviewDto {
  return {
    assetId: preview.assetId,
    cost: toMoneyString(preview.cost),
    accumulatedDepreciation: toMoneyString(preview.accumulatedDepreciation),
    netBookValue: toMoneyString(preview.netBookValue),
    proceeds: toMoneyString(preview.proceeds),
    // `toMoneyString` keeps the sign: a loss crosses the wire as a negative
    // figure and the UI renders it in parentheses (TR-RPT-05). The outcome
    // field says which it is in words, so nothing has to infer it from a
    // minus sign.
    gainLoss: toMoneyString(preview.gainLoss),
    outcome: preview.outcome,
    lines: preview.lines.map((line) => ({
      label: line.label,
      side: line.side,
      amount: toMoneyString(line.amount),
    })),
    reasoning: preview.reasoning,
  };
}

export function toAssetScheduleReportDto(report: AssetScheduleReport): AssetScheduleReportDto {
  return {
    asOf: toIsoString(report.asOf),
    assetClass: report.assetClass,
    title: report.title,
    categories: report.categories.map((category) => ({
      categoryId: category.categoryId,
      categoryName: category.categoryName,
      ...toFiguresDto(category),
      assets: category.assets.map((asset) => ({
        assetId: asset.assetId,
        assetNumber: asset.assetNumber,
        name: asset.name,
        method: asset.method,
        ...toFiguresDto(asset),
      })),
    })),
    totals: toFiguresDto(report.totals),
  };
}

/** Every column named explicitly rather than mapped over `Object.entries`,
 * so a column added to `AssetScheduleFigures` and forgotten here is a
 * compile error instead of a total that silently reads 0.00. */
function toFiguresDto(source: AssetScheduleFigures): AssetScheduleFiguresDto {
  return {
    cost: toMoneyString(source.cost),
    additions: toMoneyString(source.additions),
    disposals: toMoneyString(source.disposals),
    depreciationForPeriod: toMoneyString(source.depreciationForPeriod),
    accumulatedDepreciation: toMoneyString(source.accumulatedDepreciation),
    netBookValue: toMoneyString(source.netBookValue),
  };
}
