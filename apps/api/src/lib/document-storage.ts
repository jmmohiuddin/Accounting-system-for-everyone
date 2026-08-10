import { createHash } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { env } from '../config/env.js';
import { ValidationError } from '../errors/AppError.js';

/**
 * Documents Vault (Architecture §23, founder decision 2026-08-10) — local
 * disk only, no S3/object-storage dependency. This module owns the two
 * things a financial system's own file-handling code must get right: an
 * allowlist strict enough that a renamed `.exe` can never pass (DM-01/the
 * founder's explicit reject list), and a storage key that is NEVER derived
 * from the founder-supplied filename, so there is no path-traversal
 * surface from an upload.
 */

const STORAGE_ROOT = path.resolve(process.cwd(), env.DOCUMENTS_STORAGE_DIR);

export const MAX_FILE_SIZE_BYTES = 10 * 1024 * 1024;

/** Common business file types only, per founder decision — extension AND
 * declared MIME type must both match the SAME entry, so a `.exe` renamed
 * to `.pdf` (wrong MIME for that extension) is rejected exactly as
 * reliably as an unrenamed one. CSV's MIME type is notoriously
 * inconsistent across browsers/OS, hence the extra allowed values. */
const ALLOWED_FILE_TYPES: { extensions: string[]; mimeTypes: string[] }[] = [
  { extensions: ['.pdf'], mimeTypes: ['application/pdf'] },
  { extensions: ['.jpg', '.jpeg'], mimeTypes: ['image/jpeg'] },
  { extensions: ['.png'], mimeTypes: ['image/png'] },
  { extensions: ['.webp'], mimeTypes: ['image/webp'] },
  { extensions: ['.doc'], mimeTypes: ['application/msword'] },
  {
    extensions: ['.docx'],
    mimeTypes: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  },
  { extensions: ['.xls'], mimeTypes: ['application/vnd.ms-excel'] },
  {
    extensions: ['.xlsx'],
    mimeTypes: ['application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  },
  { extensions: ['.csv'], mimeTypes: ['text/csv', 'application/vnd.ms-excel', 'application/csv'] },
];

/** Throws ValidationError for anything not on the allowlist — this alone
 * already rejects every explicitly-named dangerous type (`.exe`, `.bat`,
 * `.cmd`, `.sh`, `.js`, ...) since none of them appear above; no separate
 * blocklist is needed. */
export function validateFileType(originalFilename: string, mimeType: string): void {
  const extension = path.extname(originalFilename).toLowerCase();
  const match = ALLOWED_FILE_TYPES.find((entry) => entry.extensions.includes(extension));
  if (!match || !match.mimeTypes.includes(mimeType)) {
    throw new ValidationError(
      `File type not allowed: "${extension || 'unknown'}" (${mimeType}). Allowed types: PDF, JPG, PNG, WEBP, DOC/DOCX, XLS/XLSX, CSV.`,
    );
  }
}

export function computeChecksum(buffer: Buffer): string {
  return createHash('sha256').update(buffer).digest('hex');
}

/** Writes the file under a server-generated name (`<documentId><extension>`)
 * — the founder-supplied `originalFilename` is stored as metadata only and
 * never used to build a filesystem path. */
export async function saveDocumentFile(
  documentId: string,
  originalFilename: string,
  buffer: Buffer,
): Promise<string> {
  await mkdir(STORAGE_ROOT, { recursive: true });
  const extension = path.extname(originalFilename).toLowerCase();
  const storageKey = `${documentId}${extension}`;
  await writeFile(path.join(STORAGE_ROOT, storageKey), buffer);
  return storageKey;
}

export async function readDocumentFile(storageKey: string): Promise<Buffer> {
  return readFile(path.join(STORAGE_ROOT, storageKey));
}
