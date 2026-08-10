import { describe, expect, it } from 'vitest';
import { computeChecksum, validateFileType } from '../../src/lib/document-storage.js';
import { ValidationError } from '../../src/errors/AppError.js';

/**
 * Documents Vault (Architecture §23, founder decision 2026-08-10). Pure
 * functions only — no disk I/O here (that's exercised via the injected
 * `DocumentFileStorage` fake in document.service.test.ts). This is where
 * the actual security-relevant logic lives: the allowlist that rejects a
 * dangerous file type must be tested directly, not just indirectly
 * through the service.
 */

describe('validateFileType', () => {
  const ACCEPTED: [string, string][] = [
    ['contract.pdf', 'application/pdf'],
    ['photo.jpg', 'image/jpeg'],
    ['photo.jpeg', 'image/jpeg'],
    ['logo.png', 'image/png'],
    ['logo.webp', 'image/webp'],
    ['letter.doc', 'application/msword'],
    ['letter.docx', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    ['sheet.xls', 'application/vnd.ms-excel'],
    ['sheet.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
    ['data.csv', 'text/csv'],
    ['data.csv', 'application/vnd.ms-excel'],
  ];

  it.each(ACCEPTED)('accepts %s (%s)', (filename, mimeType) => {
    expect(() => validateFileType(filename, mimeType)).not.toThrow();
  });

  const REJECTED_DANGEROUS: [string, string][] = [
    ['virus.exe', 'application/x-msdownload'],
    ['script.bat', 'application/x-bat'],
    ['script.cmd', 'application/x-bat'],
    ['script.sh', 'application/x-sh'],
    ['script.js', 'application/javascript'],
  ];

  it.each(REJECTED_DANGEROUS)('rejects the explicitly dangerous type %s', (filename, mimeType) => {
    expect(() => validateFileType(filename, mimeType)).toThrow(ValidationError);
  });

  it('rejects a file with no extension', () => {
    expect(() => validateFileType('README', 'text/plain')).toThrow(ValidationError);
  });

  it('rejects a mismatched extension/MIME pair (an .exe renamed to .pdf)', () => {
    expect(() => validateFileType('renamed.pdf', 'application/x-msdownload')).toThrow(
      ValidationError,
    );
  });

  it('rejects an allowed extension with a spoofed unrelated MIME type', () => {
    expect(() => validateFileType('report.pdf', 'image/png')).toThrow(ValidationError);
  });
});

describe('computeChecksum', () => {
  it('is deterministic for identical content', () => {
    const a = computeChecksum(Buffer.from('hello world'));
    const b = computeChecksum(Buffer.from('hello world'));
    expect(a).toBe(b);
  });

  it('differs for different content', () => {
    const a = computeChecksum(Buffer.from('hello world'));
    const b = computeChecksum(Buffer.from('hello there'));
    expect(a).not.toBe(b);
  });

  it('is a 64-character hex sha256 digest', () => {
    const checksum = computeChecksum(Buffer.from('hello world'));
    expect(checksum).toMatch(/^[0-9a-f]{64}$/);
  });
});
