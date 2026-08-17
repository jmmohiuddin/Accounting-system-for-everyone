import type {
  AssetCategoryDto,
  AssetClass,
  AssetDto,
  AssetScheduleDto,
  AssetScheduleReportDto,
  AssetStatus,
  CreateAssetCategoryInputDto,
  CreateAssetInputDto,
  DepreciationScheduleRowDto,
  DisposalPreviewDto,
  DisposeAssetInputDto,
  PostDepreciationResultDto,
  ReviseDepreciationTermsInputDto,
  UpdateAssetCategoryInputDto,
  UpdateAssetInputDto,
} from '@nfos/shared';
import { request } from '../http.js';

/** Company Asset Register (Architecture §13, founder decisions 2026-07-27),
 * depreciation (M12, FR-112…FR-116) and intangibles (M13, FR-120…FR-123). */

// ── FR-112: categories and their editable defaults ────────────────────

export type AssetCategoryListFilters = {
  includeArchived?: boolean;
  assetClass?: AssetClass;
};

export function listAssetCategories(
  filter: AssetCategoryListFilters = {},
): Promise<AssetCategoryDto[]> {
  return request<AssetCategoryDto[]>('/asset-categories', { query: filter });
}

export function createAssetCategory(input: CreateAssetCategoryInputDto): Promise<AssetCategoryDto> {
  return request<AssetCategoryDto>('/asset-categories', { method: 'POST', body: input });
}

export function updateAssetCategory(
  id: string,
  input: UpdateAssetCategoryInputDto,
): Promise<AssetCategoryDto> {
  return request<AssetCategoryDto>(`/asset-categories/${id}`, { method: 'PATCH', body: input });
}

export function archiveAssetCategory(id: string): Promise<void> {
  return request<void>(`/asset-categories/${id}/archive`, { method: 'POST' });
}

// ── The register ──────────────────────────────────────────────────────

export function createAsset(input: CreateAssetInputDto): Promise<AssetDto> {
  return request<AssetDto>('/assets', { method: 'POST', body: input });
}

export type AssetListFilters = {
  includeArchived?: boolean;
  categoryId?: string;
  assetClass?: AssetClass;
  status?: AssetStatus;
  tagId?: string;
};

export function listAssets(filter: AssetListFilters = {}): Promise<AssetDto[]> {
  return request<AssetDto[]>('/assets', { query: filter });
}

export function getAsset(id: string): Promise<AssetDto> {
  return request<AssetDto>(`/assets/${id}`);
}

export function updateAsset(id: string, input: UpdateAssetInputDto): Promise<AssetDto> {
  return request<AssetDto>(`/assets/${id}`, { method: 'PATCH', body: input });
}

export function archiveAsset(id: string): Promise<void> {
  return request<void>(`/assets/${id}/archive`, { method: 'POST' });
}

export function disposeAsset(id: string, input: DisposeAssetInputDto): Promise<AssetDto> {
  return request<AssetDto>(`/assets/${id}/dispose`, { method: 'POST', body: input });
}

// ── FR-113 / FR-114: the schedule, and posting it ─────────────────────

export function getDepreciationSchedule(assetId: string): Promise<AssetScheduleDto> {
  return request<AssetScheduleDto>(`/assets/${assetId}/depreciation`);
}

export function reviseDepreciationTerms(
  assetId: string,
  input: ReviseDepreciationTermsInputDto,
): Promise<AssetScheduleDto> {
  return request<AssetScheduleDto>(`/assets/${assetId}/depreciation`, {
    method: 'PATCH',
    body: input,
  });
}

export function postDuePeriods(
  input: { onOrBefore?: string; assetId?: string; limit?: number } = {},
): Promise<PostDepreciationResultDto> {
  return request<PostDepreciationResultDto>('/depreciation/post', { method: 'POST', body: input });
}

export function postOnePeriod(
  scheduleRowId: string,
): Promise<{ posted: boolean; row: DepreciationScheduleRowDto }> {
  return request<{ posted: boolean; row: DepreciationScheduleRowDto }>(
    `/depreciation/schedule-rows/${scheduleRowId}/post`,
    { method: 'POST' },
  );
}

// ── FR-115: preview before disposing ──────────────────────────────────

export function previewDisposal(assetId: string, proceeds: string): Promise<DisposalPreviewDto> {
  return request<DisposalPreviewDto>(`/assets/${assetId}/disposal-preview`, {
    query: { proceeds },
  });
}

// ── FR-116 / FR-123: the supporting schedule ──────────────────────────

export function getAssetScheduleReport(
  filter: { asOf?: string; from?: string; assetClass?: AssetClass } = {},
): Promise<AssetScheduleReportDto> {
  return request<AssetScheduleReportDto>('/reports/asset-schedule', { query: filter });
}
