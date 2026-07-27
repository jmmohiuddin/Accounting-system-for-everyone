import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { CreateAssetInputDto, DisposeAssetInputDto, UpdateAssetInputDto } from '@nfos/shared';
import { assetRegisterApi } from '@/api';
import type { AssetListFilters } from '@/api/endpoints/asset-register.js';
import { queryKeys } from '../keys.js';

/** Company Asset Register (Architecture §13, founder decisions 2026-07-27). */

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
      void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
      void queryClient.invalidateQueries({ queryKey: ['timeline'] });
    },
  });
}
