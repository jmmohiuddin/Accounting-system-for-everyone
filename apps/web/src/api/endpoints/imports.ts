import type {
  ImportCatalogDto,
  ImportKindDto,
  ImportMappingDto,
  ImportMappingPreviewDto,
  ImportPlanDto,
  ImportResultDto,
} from '@nfos/shared';
import { request } from '../http.js';
import { apiUpload } from '../upload.js';

/**
 * The CSV importer (FR-200).
 *
 * Three uploads of the same file, and that is deliberate rather than
 * wasteful. Nothing is stored between them: the preview reads the headers,
 * the dry-run validates, and the commit re-validates and writes — each from
 * the bytes the user is holding, so the checksum recorded against the
 * import attests to their file and not to a server-side copy of it. See
 * `routes/imports.ts` for the trade in full.
 *
 * The client validates nothing and counts nothing. Every message, every
 * verdict and the decision of whether a file may be imported at all comes
 * back from the server (A6) — which is what stops the screen and the
 * importer disagreeing about whether a file is importable.
 */

export interface ImportUploadParams {
  kind: ImportKindDto;
  file: File;
  /** Omitted means "use what auto-detection found", which is the ordinary
   * path. Sent when the user corrected the mapping on the preview. */
  mapping?: ImportMappingDto;
}

function toFormData(params: ImportUploadParams): FormData {
  const formData = new FormData();
  formData.set('kind', params.kind);
  if (params.mapping) formData.set('mapping', JSON.stringify(params.mapping));
  formData.set('file', params.file, params.file.name);
  return formData;
}

/** What can be imported, what each file needs, and what cannot be imported
 * — with the reason. A read; needs no file. */
export function getImportCatalog(): Promise<ImportCatalogDto> {
  return request<ImportCatalogDto>('/imports/catalog');
}

export function previewImport(params: ImportUploadParams): Promise<ImportMappingPreviewDto> {
  return apiUpload<ImportMappingPreviewDto>('/imports/preview', toFormData(params));
}

export function dryRunImport(params: ImportUploadParams): Promise<ImportPlanDto> {
  return apiUpload<ImportPlanDto>('/imports/dry-run', toFormData(params));
}

export function commitImport(params: ImportUploadParams): Promise<ImportResultDto> {
  return apiUpload<ImportResultDto>('/imports/commit', toFormData(params));
}
