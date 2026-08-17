import type { FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../../src/app.js';
import { prisma } from '../../src/lib/prisma.js';
import { getSeededFounders, isLiveDatabaseAvailable } from '../helpers/db-test.js';
import { readZipEntryNames, readZipEntryText } from '../services/export-service/zip-reader.js';

const dbAvailable = await isLiveDatabaseAvailable();

/**
 * The two export endpoints (FR-203, FR-204), through the real app against
 * the real report services.
 *
 * The service suites prove the pack's ACCOUNT of itself is right, with
 * stubbed reports. Only this suite can prove the pack is wired to the real
 * ones — that every member of the MVP tier actually resolves against a
 * live database rather than only against a fixture, and that nothing is
 * lost on the way out through the response schema, which strips any field
 * it does not declare.
 *
 * Read-only throughout: it posts nothing, so it is safe against a shared
 * database under the same write-safety policy api-integration.test.ts
 * documents.
 */
describe.skipIf(!dbAvailable)('Export routes (live database)', () => {
  let app: FastifyInstance;
  let token: string;

  beforeAll(async () => {
    app = await buildApp();
    const { maruf } = await getSeededFounders(prisma);
    token = app.jwt.sign({ founderId: maruf.id, mfaVerified: true });
  });

  afterAll(async () => {
    await app.close();
  });

  const auth = () => ({ authorization: `Bearer ${token}` });
  const PERIOD = 'startDate=2026-07-01&endDate=2026-08-31';

  async function fetchPack() {
    const res = await app.inject({
      url: `/api/v1/exports/accountant-pack?${PERIOD}`,
      headers: auth(),
    });
    expect(res.statusCode).toBe(200);
    return res.json();
  }

  describe('GET /exports/accountant-pack', () => {
    it('assembles every MVP-tier document against the real report services', async () => {
      const body = await fetchPack();
      const byId = new Map<string, { status: string; reason: string | null }>(
        body.manifest.members.map(
          (member: { id: string; status: string; reason: string | null }) => [member.id, member],
        ),
      );

      for (const id of [
        'trial-balance-unadjusted',
        'trial-balance-adjusted',
        'general-ledger',
        'balance-sheet',
        'income-statement',
        'retained-earnings',
        'ar-aging',
        'ap-aging',
        'adjusting-and-closing-entries',
        'verification-report',
      ]) {
        // The reason is asserted alongside the status so a failure names
        // WHY a member could not be produced instead of only that it
        // could not — which is the difference between a five-minute fix
        // and an afternoon.
        expect([id, byId.get(id)?.status, byId.get(id)?.reason]).toEqual([id, 'INCLUDED', null]);
      }
      expect(body.manifest.complete).toBe(true);
    });

    it('survives the response schema with its documents intact', async () => {
      const body = await fetchPack();
      // The serializer strips any field the schema does not declare, and
      // `rows` is the one field a pack is worthless without — a silently
      // emptied document is indistinguishable from a business with no
      // activity.
      for (const document of body.documents) {
        expect(document.headers.length).toBeGreaterThan(0);
        expect(Array.isArray(document.rows)).toBe(true);
        expect(typeof document.filename).toBe('string');
        expect(typeof document.coverage).toBe('string');
        for (const row of document.rows) {
          expect(row).toHaveLength(document.headers.length);
        }
      }
    });

    it('leads with a manifest document that names what is absent and why', async () => {
      const body = await fetchPack();
      expect(body.documents[0].id).toBe('manifest');

      const absent = body.manifest.members.filter(
        (member: { status: string }) => member.status === 'ABSENT',
      );
      expect(absent.length).toBeGreaterThan(0);
      const manifestText = JSON.stringify(body.documents[0].rows);
      for (const member of absent) {
        expect(manifestText).toContain(member.title);
      }
    });

    it('carries the cross-statement tie-outs the three statements assert', async () => {
      const body = await fetchPack();
      expect(body.manifest.tieOuts).toHaveLength(4);
      for (const tieOut of body.manifest.tieOuts) {
        expect(tieOut.agrees).toBe(true);
        expect(typeof tieOut.verdict).toBe('string');
      }
    });

    it('requires a period — a pack with no dates covers nothing', async () => {
      const res = await app.inject({ url: '/api/v1/exports/accountant-pack', headers: auth() });
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe('VALIDATION_ERROR');
    });

    it('rejects a period that runs backwards, and says how to fix it', async () => {
      const res = await app.inject({
        url: '/api/v1/exports/accountant-pack?startDate=2026-08-31&endDate=2026-07-01',
        headers: auth(),
      });
      expect(res.statusCode).toBe(400);
      // Not just a rejection: the message names the correction, so the
      // founder is not left guessing which of the two dates is wrong.
      expect(res.json().error.message).toContain('Swap the two');
    });
  });

  /**
   * FR-203's "one download", over HTTP.
   *
   * The packaging step has its own suite against fixtures; what only this
   * one can prove is that the bytes survive Fastify — that the route is not
   * handing a stream to a JSON serializer, and that a browser is told to
   * save it as a file rather than render it.
   */
  describe('GET /exports/accountant-pack/archive', () => {
    async function fetchArchive(query = PERIOD) {
      const res = await app.inject({
        url: `/api/v1/exports/accountant-pack/archive?${query}`,
        headers: auth(),
      });
      return res;
    }

    it('sends a real zip a browser is told to save as one file', async () => {
      const res = await fetchArchive();

      expect(res.statusCode).toBe(200);
      expect(res.headers['content-type']).toBe('application/zip');
      expect(res.headers['content-disposition']).toBe(
        'attachment; filename="accountant-pack-2026-07-01-to-2026-08-31.zip"',
      );
      // The compressed size is not known until the last byte is written, so
      // a Content-Length here would be a lie or a buffered archive.
      expect(res.headers['content-length']).toBeUndefined();
      // PK — read from the wire, not from anything this test constructed.
      expect(res.rawPayload.subarray(0, 2).toString('latin1')).toBe('PK');
    });

    it('contains every document the pack claims, under its own filename', async () => {
      const res = await fetchArchive();
      const names = readZipEntryNames(res.rawPayload);

      const body = await fetchPack();
      const expected = [
        'READ-ME-FIRST.txt',
        ...body.documents.map((document: { filename: string }) => document.filename),
      ];
      // Every CSV the JSON endpoint returns is in the archive. Both sides
      // come from one assembler, so the two downloads can never disagree
      // about what a pack for this period contains.
      for (const name of expected) {
        expect(names, `${name} must be in the archive`).toContain(name);
      }
      expect(names[0]).toBe('READ-ME-FIRST.txt');
      expect(names).toContain('manifest.csv');
    });

    it('carries the manifest inside the archive, absences and all', async () => {
      const res = await fetchArchive();

      // What reaches the accountant is files. An account of the pack that
      // lived only in the JSON envelope would be read by nobody who opens
      // the zip.
      expect(readZipEntryText(res.rawPayload, 'manifest.csv')).toContain('Depreciation Schedule');
      expect(readZipEntryText(res.rawPayload, 'READ-ME-FIRST.txt')).toContain(
        'WHAT IS DELIBERATELY NOT IN THIS ARCHIVE',
      );
    });

    it('dates the aging at the period end, with no caveat left behind', async () => {
      const res = await fetchArchive();
      const names = readZipEntryNames(res.rawPayload);
      const manifest = readZipEntryText(res.rawPayload, 'manifest.csv');

      // Against the REAL due-tracking services this time. The date is read
      // off the AGING'S OWN manifest lines, not searched for anywhere in the
      // file: every other document in this pack is dated at the period end
      // too, so a whole-file `toContain` would pass on a pack whose aging
      // was still dated at the moment it was produced.
      for (const filename of ['ar-aging.csv', 'ap-aging.csv']) {
        const line = manifest.split('\r\n').find((row) => row.includes(`,${filename},`));
        expect(line, `${filename} must have a manifest line`).toBeDefined();
        expect(line, filename).toContain('as at 2026-08-31');
      }

      expect(manifest).not.toContain('NOT at the period end');
      expect(names).not.toContain('ar-aging.caveats.txt');
      expect(names).not.toContain('ap-aging.caveats.txt');
    });

    it('fails as a clean 400 rather than as a truncated download', async () => {
      // The pack is assembled BEFORE a byte is sent. Once the stream has
      // started there is no status code left to send.
      const res = await fetchArchive('startDate=2026-08-31&endDate=2026-07-01');
      expect(res.statusCode).toBe(400);
      expect(res.headers['content-type']).toContain('application/json');
      expect(res.json().error.message).toContain('Swap the two');
    });

    it('requires authentication', async () => {
      const res = await app.inject({ url: `/api/v1/exports/accountant-pack/archive?${PERIOD}` });
      expect(res.statusCode).toBe(401);
    });
  });

  describe('GET /exports/data', () => {
    it('exports every table with its format documented in the payload', async () => {
      const res = await app.inject({ url: '/api/v1/exports/data', headers: auth() });
      expect(res.statusCode).toBe(200);
      const body = res.json();

      expect(body.format.name).toBe('nimikh-books-data-export');
      expect(body.format.valueEncoding).toContain('__t');
      expect(body.format.tableOrder).toContain('journal_entries');
      expect(body.tables.accounts.length).toBeGreaterThan(0);
      expect(body.rowCounts.accounts).toBe(body.tables.accounts.length);
    });

    /**
     * The whole reason this is a separate thing from the backup. The
     * backup must round-trip credentials or a restore produces a system
     * nobody can log into; this file is downloaded and mailed, so it must
     * not carry one.
     */
    it('carries no authentication material anywhere in the body', async () => {
      const res = await app.inject({ url: '/api/v1/exports/data', headers: auth() });
      const body = res.json();

      expect(body.tables.refresh_tokens).toBeUndefined();
      for (const founder of body.tables.founders) {
        expect(founder.password_hash).toBeNull();
        expect(founder.mfa_secret_encrypted).toBeNull();
        // Blanked, not dropped — a reader must see the column exists and
        // was withheld rather than infer a schema difference.
        expect('password_hash' in founder).toBe(true);
      }
      expect(res.body).not.toContain('$argon2');
    });

    it('names what it withheld, so nothing disappears unannounced', async () => {
      const res = await app.inject({ url: '/api/v1/exports/data', headers: auth() });
      const body = res.json();
      expect(body.format.excludedTables.refresh_tokens).toBeTruthy();
      expect(body.format.redactedColumns['founders.password_hash']).toBeTruthy();
      expect(body.format.redactionNote).toContain('Nothing financial is withheld');
    });

    it('withholds nothing financial', async () => {
      const res = await app.inject({ url: '/api/v1/exports/data', headers: auth() });
      const body = res.json();
      // The ledger itself, in full: this export exists so the founder can
      // leave, and a partial history they cannot notice is partial would
      // be worse than none.
      for (const table of ['accounts', 'journal_entries', 'journal_lines', 'money_accounts']) {
        // PRESENT, not non-empty. This suite runs against a freshly seeded
        // database with no postings in it, and asserting rows here would
        // be asserting the seed rather than the export. What matters is
        // that the table is exported at all: an omitted table and an empty
        // one are indistinguishable to a reader, which is the whole reason
        // `rowCounts` exists.
        expect(Object.keys(body.tables)).toContain(table);
        expect(Array.isArray(body.tables[table])).toBe(true);
        expect(body.rowCounts[table]).toBe(body.tables[table].length);
      }
    });
  });

  it('both export endpoints require authentication', async () => {
    const pack = await app.inject({ url: `/api/v1/exports/accountant-pack?${PERIOD}` });
    const data = await app.inject({ url: '/api/v1/exports/data' });
    expect(pack.statusCode).toBe(401);
    expect(data.statusCode).toBe(401);
  });
});
