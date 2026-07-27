import type {
  AssetCategory,
  AssetDto,
  AssetStatus,
  CreateAssetInputDto,
  DisposeAssetInputDto,
  UpdateAssetInputDto,
} from '@nfos/shared';
import { request } from '../http.js';

/** Company Asset Register (Architecture §13, founder decisions 2026-07-27). */

export function createAsset(input: CreateAssetInputDto): Promise<AssetDto> {
  return request<AssetDto>('/assets', { method: 'POST', body: input });
}

export type AssetListFilters = {
  includeArchived?: boolean;
  category?: AssetCategory;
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
