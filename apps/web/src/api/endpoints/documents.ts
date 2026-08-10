import type { DocumentDto } from '@nfos/shared';
import { ApiError } from '../errors.js';
import { getAuthHooks, request } from '../http.js';
import { apiUpload } from '../upload.js';

/** Documents Vault (Architecture §23, founder decision 2026-08-10). Files
 * live on local disk on the server; the frontend only ever reaches them
 * through the authenticated download endpoint below — the storage path
 * itself is never exposed. */

export type DocumentListFilter = {
  linkedEntityType: string;
  linkedEntityId: string;
  includeArchived?: boolean;
};

export interface UploadDocumentInput {
  file: File;
  documentType: string;
  linkedEntityType: string;
  linkedEntityId: string;
}

export function uploadDocument(input: UploadDocumentInput): Promise<DocumentDto> {
  const formData = new FormData();
  formData.set('file', input.file);
  formData.set('documentType', input.documentType);
  formData.set('linkedEntityType', input.linkedEntityType);
  formData.set('linkedEntityId', input.linkedEntityId);
  return apiUpload<DocumentDto>('/documents', formData);
}

export function listDocuments(filter: DocumentListFilter): Promise<DocumentDto[]> {
  return request<DocumentDto[]>('/documents', { query: filter });
}

export function getDocument(id: string): Promise<DocumentDto> {
  return request<DocumentDto>(`/documents/${id}`);
}

export function archiveDocument(id: string): Promise<void> {
  return request<void>(`/documents/${id}/archive`, { method: 'POST' });
}

const BASE_URL = import.meta.env.VITE_API_BASE_URL ?? '/api/v1';

/** Fetches the file with the Bearer header attached (a plain `<a href>`
 * can't carry it) and triggers a browser download via a Blob URL — same
 * "synthetic anchor click" technique `lib/csv-export.ts`'s `downloadCsv`
 * already uses, just sourced from a real server response instead of a
 * client-generated string. */
export async function downloadDocument(id: string, filename: string): Promise<void> {
  const headers = new Headers();
  const token = getAuthHooks()?.getAccessToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(`${BASE_URL}/documents/${id}/download`, { headers });
  if (!response.ok) {
    const body = await response.json().catch(() => ({
      error: { code: 'UNKNOWN_ERROR', message: response.statusText, requestId: '' },
    }));
    throw new ApiError(body, response.status);
  }

  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  URL.revokeObjectURL(url);
}
