import { describe, expect, it } from 'vitest';
import { TABLE_RESTORE_ORDER, type ExportedData } from '../../../src/lib/backup.js';
import {
  buildDataExport,
  dataExportFormat,
  redact,
} from '../../../src/services/export-service/data-export.js';

/**
 * FR-204 — the full data export.
 *
 * Two things are worth testing here and they pull in opposite directions.
 *
 *   1. **Nothing financial may be withheld.** A data export exists so the
 *      founder can leave, and one that quietly dropped a table would hand
 *      them a partial history they had no way to notice was partial.
 *   2. **No credential may be included.** This file is downloaded, mailed
 *      and left in a Downloads folder. A password hash there is a password
 *      hash there, whatever the intent was.
 *
 * The tests below assert both, and — as important — assert that every
 * omission is NAMED in the format block, so the reader can tell a table
 * that is empty from one that was withheld.
 */

const GENERATED_AT = new Date('2026-09-30T10:00:00.000Z');

function sampleData(): ExportedData {
  return {
    founders: [
      {
        id: 'f1',
        name: 'Maruf',
        password_hash: '$argon2id$v=19$m=65536,t=3,p=4$SECRET',
        mfa_secret_encrypted: 'iv.tag.ciphertext',
        mfa_enabled: true,
      },
    ],
    refresh_tokens: [{ id: 'r1', founder_id: 'f1', token_hash: 'a-live-session-token-hash' }],
    accounts: [{ id: 'a1', code: '1100', name: 'Cash at Bank' }],
    journal_lines: [{ id: 'l1', debit: { __t: 'decimal', v: '100.00' } }],
  };
}

describe('The full data export (FR-204)', () => {
  describe('what it withholds, and says it withholds', () => {
    it('excludes the refresh-token table entirely', () => {
      const result = redact(sampleData());
      expect(result.refresh_tokens).toBeUndefined();
      expect(dataExportFormat().excludedTables).toHaveProperty('refresh_tokens');
      expect(dataExportFormat().excludedTables.refresh_tokens).toContain('credential');
    });

    it('blanks the password hash and the encrypted TOTP secret', () => {
      const result = redact(sampleData());
      const founder = result.founders![0]!;

      expect(founder.password_hash).toBeNull();
      expect(founder.mfa_secret_encrypted).toBeNull();
      // Blanked, not dropped: a missing key reads as a schema difference,
      // and a reader must be able to see that the column exists and was
      // withheld.
      expect('password_hash' in founder).toBe(true);
      expect('mfa_secret_encrypted' in founder).toBe(true);
    });

    it('leaves everything that is not a credential alone', () => {
      const result = redact(sampleData());
      expect(result.founders![0]!.name).toBe('Maruf');
      expect(result.founders![0]!.mfa_enabled).toBe(true);
      expect(result.accounts).toEqual([{ id: 'a1', code: '1100', name: 'Cash at Bank' }]);
      expect(result.journal_lines).toEqual([{ id: 'l1', debit: { __t: 'decimal', v: '100.00' } }]);
    });

    it('names every withheld column, so nothing disappears unannounced', () => {
      const format = dataExportFormat();
      expect(Object.keys(format.redactedColumns).sort()).toEqual([
        'founders.mfa_secret_encrypted',
        'founders.password_hash',
      ]);
      for (const reason of Object.values(format.redactedColumns)) {
        expect(reason.length).toBeGreaterThan(0);
      }
      expect(format.redactionNote).toContain('Nothing financial is withheld');
    });

    it('no credential survives into a built export', () => {
      const exported = buildDataExport(sampleData(), GENERATED_AT);
      const body = JSON.stringify(exported);
      expect(body).not.toContain('$argon2id');
      expect(body).not.toContain('iv.tag.ciphertext');
      expect(body).not.toContain('a-live-session-token-hash');
    });
  });

  describe('what it says about itself', () => {
    /**
     * FR-204 asks for a documented open format. A format documented only
     * in the code that writes it is documented for whoever has the code —
     * which is exactly not the person a data export exists for.
     */
    it('documents its own value encoding, including the exact-decimal tagging', () => {
      const format = dataExportFormat();
      expect(format.valueEncoding).toContain('__t');
      expect(format.valueEncoding).toContain('decimal');
      expect(format.valueEncoding).toContain('never a JSON number');
    });

    it('lists the tables in dependency order, and says why that order', () => {
      const format = dataExportFormat();
      expect(format.tableOrder[0]).toBe('founders');
      expect(format.tableOrder.indexOf('journal_lines')).toBeGreaterThan(
        format.tableOrder.indexOf('journal_entries'),
      );
      expect(format.tableOrderNote).toContain('dependency order');
    });

    it('reuses the backup engine’s table list rather than keeping a second one', () => {
      // A second list is how a migration adds a table, one list is updated,
      // and the export silently starts omitting it — with nothing to
      // notice, because "no rows" and "not exported" look identical.
      const expected = TABLE_RESTORE_ORDER.filter((table) => table !== 'refresh_tokens');
      expect(dataExportFormat().tableOrder).toEqual([...expected]);
    });

    it('states a row count per table, so empty is distinguishable from dropped', () => {
      const exported = buildDataExport(sampleData(), GENERATED_AT);
      expect(exported.rowCounts).toEqual({ founders: 1, accounts: 1, journal_lines: 1 });
      expect(exported.rowCounts.refresh_tokens).toBeUndefined();
    });

    it('says it is not a backup', () => {
      // A backup must round-trip credentials or a restore produces a
      // system nobody can log into; this deliberately cannot.
      expect(dataExportFormat().description).toContain('stored rows, not a report');
      expect(dataExportFormat().name).toBe('nimikh-books-data-export');
      expect(dataExportFormat().version).toBe(1);
    });
  });

  it('derives nothing — the rows out are the rows in', () => {
    const input = sampleData();
    const exported = buildDataExport(input, GENERATED_AT);
    expect(exported.generatedAt).toBe(GENERATED_AT);
    expect(exported.tables.accounts).toEqual(input.accounts);
  });

  it('does not mutate the data it was given', () => {
    const input = sampleData();
    redact(input);
    expect(input.founders![0]!.password_hash).toBe('$argon2id$v=19$m=65536,t=3,p=4$SECRET');
    expect(input.refresh_tokens).toHaveLength(1);
  });
});
