import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type {
  AssetClass,
  CreateAssetCategoryInputDto,
  CreateAssetInputDto,
  DisposeAssetInputDto,
  ReviseDepreciationTermsInputDto,
  UpdateAssetCategoryInputDto,
  UpdateAssetInputDto,
} from '@nfos/shared';
import { assetRegisterApi } from '@/api';
import type { AssetCategoryListFilters, AssetListFilters } from '@/api/endpoints/asset-register.js';
import { queryKeys } from '../keys.js';

/** Company Asset Register (Architecture §13, founder decisions 2026-07-27),
 * depreciation (M12) and intangibles (M13). */

export function useAssets(filter: AssetListFilters = {}) {
  return useQuery({
    queryKey: queryKeys.assetRegister.assets(filter),
    queryFn: () => assetRegisterApi.listAssets(filter),
  });
}

export function useAsset(id: string | undefined) {
  return useQuery({
    queryKey: queryKeys.assetRegister.asset(id ?? ''),
    queryFn: () => assetRegisterApi.getAsset(id!),
    enabled: Boolean(id),
  });
}

export function useAssetCategories(filter: AssetCategoryListFilters = {}) {
  return useQuery({
    queryKey: queryKeys.assetRegister.categories(filter),
    queryFn: () => assetRegisterApi.listAssetCategories(filter),
  });
}

export function useCreateAssetCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateAssetCategoryInputDto) => assetRegisterApi.createAssetCategory(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['asset-register', 'categories'] });
    },
  });
}

export function useUpdateAssetCategory() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateAssetCategoryInputDto }) =>
      assetRegisterApi.updateAssetCategory(id, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['asset-register', 'categories'] });
      // NOT the assets: FR-112 calls these DEFAULTS, and editing one does
      // not touch an asset already classified under it. Invalidating the
      // asset list here would suggest otherwise by making rows flicker.
    },
  });
}

export function useAcquireAsset() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CreateAssetInputDto) => assetRegisterApi.createAsset(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['asset-register'] });
      // Acquisition posts a real journal entry -- Dashboard's "Company
      // Assets" figure (already live, Money Snapshot) and Timeline also
      // need to refresh, same as any other posting.
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['timeline'] });
    },
  });
}

export function useUpdateAsset() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: string; input: UpdateAssetInputDto }) =>
      assetRegisterApi.updateAsset(id, input),
    onSuccess: (asset) => {
      void queryClient.invalidateQueries({ queryKey: ['asset-register', 'assets'] });
      void queryClient.invalidateQueries({ queryKey: queryKeys.assetRegister.asset(asset.id) });
    },
  });
}

export function useArchiveAsset() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => assetRegisterApi.archiveAsset(id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['asset-register'] });
    },
  });
}

export function useDisposeAsset(assetId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: DisposeAssetInputDto) => assetRegisterApi.disposeAsset(assetId, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.assetRegister.asset(assetId) });
      void queryClient.invalidateQueries({ queryKey: ['asset-register', 'assets'] });
      // Disposal closes every remaining SCHEDULED period, so the schedule
      // on screen is stale the moment this returns.
      void queryClient.invalidateQueries({ queryKey: queryKeys.assetRegister.schedule(assetId) });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['timeline'] });
    },
  });
}

// ── FR-113 / FR-114: the schedule, and posting it ─────────────────────

export function useDepreciationSchedule(assetId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.assetRegister.schedule(assetId ?? ''),
    queryFn: () => assetRegisterApi.getDepreciationSchedule(assetId!),
    enabled: Boolean(assetId),
  });
}

export function useReviseDepreciationTerms(assetId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ReviseDepreciationTermsInputDto) =>
      assetRegisterApi.reviseDepreciationTerms(assetId, input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.assetRegister.schedule(assetId) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.assetRegister.asset(assetId) });
      void queryClient.invalidateQueries({ queryKey: ['asset-register', 'assets'] });
    },
  });
}

/** FR-114's review-before-post: one named period, on demand. */
export function usePostDepreciationPeriod(assetId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (scheduleRowId: string) => assetRegisterApi.postOnePeriod(scheduleRowId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.assetRegister.schedule(assetId) });
      // Posting can take the asset to FULLY_DEPRECIATED, which is on the
      // asset row, not the schedule.
      void queryClient.invalidateQueries({ queryKey: queryKeys.assetRegister.asset(assetId) });
      void queryClient.invalidateQueries({ queryKey: ['asset-register', 'assets'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['timeline'] });
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
    },
  });
}

/** FR-114 in bulk — every period that has ended, across every asset. */
export function usePostDueDepreciation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: { onOrBefore?: string; assetId?: string; limit?: number } = {}) =>
      assetRegisterApi.postDuePeriods(input),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['asset-register'] });
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['timeline'] });
      void queryClient.invalidateQueries({ queryKey: ['reports'] });
    },
  });
}

// ── FR-115: preview before disposing ──────────────────────────────────

/** Disabled until a proceeds figure exists. A preview of "dispose for
 * nothing" is a real question, so `'0.00'` is a valid enabled state and
 * only an EMPTY string turns the query off. */
export function useDisposalPreview(assetId: string | undefined, proceeds: string) {
  return useQuery({
    queryKey: queryKeys.assetRegister.disposalPreview(assetId ?? '', proceeds),
    queryFn: () => assetRegisterApi.previewDisposal(assetId!, proceeds),
    enabled: Boolean(assetId) && proceeds !== '',
  });
}

// ── FR-116 / FR-123: the supporting schedule ──────────────────────────

export function useAssetScheduleReport(
  filter: { asOf?: string; from?: string; assetClass?: AssetClass } = {},
) {
  return useQuery({
    queryKey: queryKeys.assetRegister.scheduleReport(filter),
    queryFn: () => assetRegisterApi.getAssetScheduleReport(filter),
  });
}
