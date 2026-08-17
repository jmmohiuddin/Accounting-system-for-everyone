import { describe, expect, it } from 'vitest';
import { buildAccountantPack } from '../../../src/services/export-service/accountant-pack.js';
import {
  ARCHIVE_CONTENT_TYPE,
  archiveFilename,
  packArchiveEntries,
  streamPackArchive,
} from '../../../src/services/export-service/pack-archive.js';
import type { AccountantPack } from '../../../src/services/export-service/types.js';
import { PERIOD_END, PERIOD_START, packDeps, type FixtureOptions } from './pack-fixtures.js';
import { readZipEntries, readZipEntryNames, readZipEntryText } from './zip-reader.js';

/**
 * FR-203's "one download" — the pack as a zip.
 *
 * ── What these tests are for ───────────────────────────────────────────
 *
 * The assembler's own suite proves WHAT is in a pack. This suite proves
 * that all of it survives the packaging, which is a different failure and
 * a quieter one: a zip that opens is not a zip that is complete, and a
 * missing member looks from the outside exactly like a business with
 * nothing to report.
 *
 * So every assertion below reads the produced BYTES back through
 * `zip-reader.ts` — a central-directory walker that shares no code with
 * `archiver` — rather than trusting the entry list we asked for. A test
 * that checked the status code, or that re-read the archive with the
 * library that wrote it, would prove nothing about either.
 */

const GENERATED_AT = new Date('2026-09-30T10:00:00.000Z');
const PERIOD = { startDate: PERIOD_START, endDate: PERIOD_END };
/** A period end on a different DAY from `GENERATED_AT`, for telling a
 * document dated at the period end from one dated at the moment the pack
 * was produced — in the default fixture they fall on the same day. */
const JUNE_END = new Date('2026-06-30T23:59:59.999Z');

function build(options: FixtureOptions = {}): Promise<AccountantPack> {
  return buildAccountantPack(packDeps(options), PERIOD, GENERATED_AT);
}

/** Streams the archive to completion and hands back the bytes a browser
 * would have saved. */
async function archiveOf(pack: AccountantPack): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of streamPackArchive(pack)) {
    chunks.push(chunk as Buffer);
  }
  return Buffer.concat(chunks);
}

/**
 * The entry list a complete pack must produce, in archive order.
 *
 * Written out by hand rather than derived from the pack, deliberately. A
 * list computed from the same object the writer reads would agree with it
 * however wrong both were; this one disagrees the moment a document stops
 * being written or is written under a name an accountant is not expecting.
 */
const COMPLETE_PACK_ENTRIES = [
  'READ-ME-FIRST.txt',
  'manifest.csv',
  'trial-balance-unadjusted.csv',
  'trial-balance-adjusted.csv',
  'general-ledger.csv',
  'general-ledger.caveats.txt',
  'balance-sheet.csv',
  'income-statement.csv',
  'retained-earnings.csv',
  // No `.caveats.txt` beside either aging file: both are now dated at the
  // period end, so there is nothing left for a reader to assume wrongly.
  'ar-aging.csv',
  'ap-aging.csv',
  'adjusting-and-closing-entries.csv',
  'adjusting-and-closing-entries.caveats.txt',
  'verification-report.csv',
];

describe('The Accountant Pack as one archive (FR-203)', () => {
  describe('what the archive actually contains', () => {
    it('contains every expected entry, by name, read back out of the bytes', async () => {
      const archive = await archiveOf(await build());
      expect(readZipEntryNames(archive)).toEqual(COMPLETE_PACK_ENTRIES);
    });

    it('gives each document its own file rather than one combined sheet', async () => {
      const archive = await archiveOf(await build());
      // The whole point of the change. An accountant asks for
      // balance-sheet.csv, not for row 412 of a sheet containing
      // everything.
      const balanceSheet = readZipEntryText(archive, 'balance-sheet.csv');
      expect(balanceSheet.split('\r\n')[0]).toBe('Row,Section,Code,Account,Placement,Amount');
      expect(balanceSheet).toContain('Total Assets');
      // …and nothing else's rows.
      expect(balanceSheet).not.toContain('Cash at Bank,7850.00');
    });

    it('writes no entry for a member that could not be produced', async () => {
      const archive = await archiveOf(await build({ failing: ['verification'] }));
      const names = readZipEntryNames(archive);

      expect(names).not.toContain('verification-report.csv');
      // Not silently, though: the fault is stated in both prose entries.
      expect(readZipEntryText(archive, 'READ-ME-FIRST.txt')).toContain(
        'WHAT COULD NOT BE PRODUCED',
      );
      expect(readZipEntryText(archive, 'READ-ME-FIRST.txt')).toContain('Verification blew up');
      expect(readZipEntryText(archive, 'manifest.csv')).toContain('UNAVAILABLE');
    });

    it('writes every row of every document, none truncated by the packaging', async () => {
      const pack = await build({ withAdjusting: true, withClosing: true });
      const archive = await archiveOf(pack);

      for (const document of pack.documents) {
        const text = readZipEntryText(archive, document.filename);
        // One header line plus one line per row. A packaging step that
        // dropped a row would still produce a perfectly valid zip.
        expect(text.trimEnd().split('\r\n'), document.filename).toHaveLength(
          document.rows.length + 1,
        );
      }
    });

    it('escapes a cell containing a comma rather than splitting the row on it', async () => {
      const archive = await archiveOf(await build());
      const manifest = readZipEntryText(archive, 'manifest.csv');
      // The absence reasons are long prose full of commas. A row that split
      // on one would put a sentence fragment under the "Rows" heading.
      expect(manifest).toContain('"');
      for (const line of manifest.trimEnd().split('\r\n')) {
        expect(countUnquotedCommas(line), line.slice(0, 60)).toBe(6);
      }
    });
  });

  describe('the manifest, inside the archive', () => {
    it('travels as manifest.csv, unchanged from the pack the API returns', async () => {
      const pack = await build();
      const archive = await archiveOf(pack);
      const manifest = pack.documents.find((document) => document.id === 'manifest')!;

      const lines = readZipEntryText(archive, 'manifest.csv').trimEnd().split('\r\n');
      expect(lines[0]).toBe(manifest.headers.join(','));
      expect(lines).toHaveLength(manifest.rows.length + 1);
    });

    it('names what is deliberately absent, each with its reason', async () => {
      const pack = await build();
      const archive = await archiveOf(pack);
      const readMe = readZipEntryText(archive, 'READ-ME-FIRST.txt');
      const manifest = readZipEntryText(archive, 'manifest.csv');

      expect(readMe).toContain('WHAT IS DELIBERATELY NOT IN THIS ARCHIVE');
      for (const member of pack.manifest.members.filter((entry) => entry.status === 'ABSENT')) {
        // The TITLE alone is not enough. A pack that listed three names
        // with no reasons would leave the reader unable to tell a missing
        // engine from a missing file.
        expect(readMe, member.id).toContain(member.title);
        expect(readMe, `${member.id} must carry its reason`).toContain(member.reason);
        expect(manifest, `${member.id} in manifest.csv`).toContain(member.title);
      }
      expect(pack.manifest.members.filter((entry) => entry.status === 'ABSENT')).toHaveLength(3);
    });

    it('states the reason absence is named rather than shipped empty', async () => {
      const readMe = readZipEntryText(await archiveOf(await build()), 'READ-ME-FIRST.txt');
      expect(readMe).toContain(
        'An empty schedule is not a neutral placeholder: it asserts that there is nothing to ' +
          'report',
      );
    });

    it('ships no file at all for an engine that does not exist', async () => {
      const names = readZipEntryNames(await archiveOf(await build()));
      for (const id of ['depreciation', 'inventory', 'cash-flow']) {
        expect(names.filter((name) => name.includes(id))).toEqual([]);
      }
    });

    it('carries the period, the basis and the completeness statement in prose', async () => {
      const pack = await build();
      const readMe = readZipEntryText(await archiveOf(pack), 'READ-ME-FIRST.txt');

      expect(readMe).toContain('2026-09-01 to 2026-09-30');
      expect(readMe).toContain('ACCRUAL');
      expect(readMe).toContain('Status:    COMPLETE');
      expect(readMe).toContain(pack.manifest.completenessStatement);
    });

    it('says INCOMPLETE in prose when a member failed', async () => {
      const readMe = readZipEntryText(
        await archiveOf(await build({ failing: ['arAging'] })),
        'READ-ME-FIRST.txt',
      );
      expect(readMe).toContain('Status:    INCOMPLETE');
      expect(readMe).toContain('a fault, not a limitation');
    });
  });

  /**
   * `getClientDueReport(asOf)` and `getVendorDueReport(asOf)` now take an
   * as-at date, so the aging in a pack for a closed period stands at that
   * period's end. The caveat that used to travel three ways through this
   * archive existed only to admit it could not, and is gone.
   */
  describe('the aging, now that it is dated at the period end', () => {
    it('carries no as-at caveat anywhere in the archive', async () => {
      const archive = await archiveOf(await build());
      const names = readZipEntryNames(archive);

      expect(names).not.toContain('ar-aging.caveats.txt');
      expect(names).not.toContain('ap-aging.caveats.txt');
      // Not in the manifest or the prose note either. A warning kept alive
      // after the thing it warned about was fixed is worse than none: it
      // trains the reader to skip the section the real caveats live in.
      for (const entry of ['manifest.csv', 'READ-ME-FIRST.txt']) {
        expect(readZipEntryText(archive, entry), entry).not.toContain('NOT at the period end');
        expect(readZipEntryText(archive, entry), entry).not.toContain("today's aging");
      }
    });

    it('heads the aging files with the period end, not with the moment produced', async () => {
      // Produced in September, for a period that closed in June — the only
      // shape in which the two dates can be told apart.
      const pack = await buildAccountantPack(
        packDeps(),
        { startDate: new Date('2026-06-01T00:00:00.000Z'), endDate: JUNE_END },
        GENERATED_AT,
      );
      const manifest = readZipEntryText(await archiveOf(pack), 'manifest.csv');

      // Read off each aging document's OWN manifest line rather than
      // searched for anywhere in the file, so the assertion cannot be
      // satisfied by some other document that happens to carry the date.
      for (const filename of ['ar-aging.csv', 'ap-aging.csv']) {
        const line = manifest.split('\r\n').find((row) => row.includes(`,${filename},`));
        expect(line, `${filename} must have a manifest line`).toBeDefined();
        expect(line, filename).toContain('as at 2026-06-30');
      }
    });

    it('leaves the aging CSVs themselves exactly as the assembler wrote them', async () => {
      const pack = await build();
      const archive = await archiveOf(pack);
      const document = pack.documents.find((entry) => entry.id === 'ar-aging')!;

      // Notes are packaging, not content — nothing this module writes ever
      // reaches a CSV. Prose in a money column would mean the file saved on
      // its own from the screen differed from the one in the archive.
      const lines = readZipEntryText(archive, 'ar-aging.csv').trimEnd().split('\r\n');
      expect(lines).toHaveLength(document.rows.length + 1);
      expect(lines[0]).toBe(document.headers.join(','));
    });

    it('writes no caveats file for a document that has none', async () => {
      // The loan split was available here, so the Balance Sheet has nothing
      // to warn about — and an empty note beside a file reads as a warning
      // whose text went missing.
      const names = readZipEntryNames(await archiveOf(await build({ loansAvailable: true })));
      expect(names).not.toContain('balance-sheet.caveats.txt');
    });

    it('writes one when the loan split was unavailable', async () => {
      const archive = await archiveOf(await build({ loansAvailable: false }));
      expect(readZipEntryNames(archive)).toContain('balance-sheet.caveats.txt');
      expect(readZipEntryText(archive, 'balance-sheet.caveats.txt')).toContain(
        'flatters the current ratio',
      );
    });
  });

  describe('what the browser is told', () => {
    it('names the file from the pack’s own period', async () => {
      const pack = await build();
      expect(archiveFilename(pack.manifest)).toBe('accountant-pack-2026-09-01-to-2026-09-30.zip');
      expect(ARCHIVE_CONTENT_TYPE).toBe('application/zip');
    });
  });

  describe('the packaging computes nothing', () => {
    it('adds no figure that was not already in the pack', async () => {
      const pack = await build();
      const archive = await archiveOf(pack);
      const known = new Set(pack.documents.flatMap((document) => document.rows.flat()));

      for (const document of pack.documents) {
        for (const line of readZipEntryText(archive, document.filename).trimEnd().split('\r\n')) {
          for (const cell of parseCsvLine(line)) {
            // Any money-shaped token in the archive must be one the report
            // services already produced. A total invented by the packaging
            // step would be a second implementation of a figure that has
            // exactly one owner.
            if (/^-?\d+\.\d{2}$/.test(cell)) {
              expect(known.has(cell), `${cell} in ${document.filename}`).toBe(true);
            }
          }
        }
      }
    });
  });

  describe('streaming', () => {
    it('emits the archive in chunks rather than as one buffered result', async () => {
      const chunks: number[] = [];
      for await (const chunk of streamPackArchive(await build({ withAdjusting: true }))) {
        chunks.push((chunk as Buffer).length);
      }
      // The pack's rows are the assembler's and already in memory; what
      // must never be assembled whole is the archive itself, on a box with
      // 1GB of RAM.
      expect(chunks.length).toBeGreaterThan(1);
    });

    it('is deterministic — the same pack produces the same bytes twice', async () => {
      const pack = await build();
      const [first, second] = await Promise.all([archiveOf(pack), archiveOf(pack)]);
      // Entries are stamped with the pack's own `generatedAt`, not with the
      // moment each one happened to be written.
      expect(first.equals(second)).toBe(true);
    });

    it('records each entry’s real uncompressed size in the central directory', async () => {
      const entries = readZipEntries(await archiveOf(await build()));
      for (const entry of entries) {
        expect(entry.size, entry.name).toBe(Buffer.byteLength(entry.text, 'utf8'));
      }
    });
  });

  /**
   * R-09 / TR-VER-02. An entry-list assertion that has only ever been seen
   * passing is an assertion that today's code happens to be clean, not a
   * check. These prove it goes red on the failure it exists to catch.
   */
  describe('the check itself can fail', () => {
    /** A pack with one document removed — what a regression in the
     * assembler, or a packaging step that skipped a member, would look
     * like from the outside. */
    function withoutDocument(pack: AccountantPack, id: string): AccountantPack {
      return { ...pack, documents: pack.documents.filter((document) => document.id !== id) };
    }

    it('goes red when a document is missing from the archive', async () => {
      const archive = await archiveOf(withoutDocument(await build(), 'balance-sheet'));
      const names = readZipEntryNames(archive);

      // The assertion the passing test makes, shown failing.
      expect(() => expect(names).toEqual(COMPLETE_PACK_ENTRIES)).toThrow();
      expect(names).not.toContain('balance-sheet.csv');
      expect(names).toHaveLength(COMPLETE_PACK_ENTRIES.length - 1);
    });

    it('goes red when a document is written under the wrong name', async () => {
      const pack = await build();
      const renamed: AccountantPack = {
        ...pack,
        documents: pack.documents.map((document) =>
          document.id === 'income-statement'
            ? { ...document, filename: 'income statement (1).csv' }
            : document,
        ),
      };
      const names = readZipEntryNames(await archiveOf(renamed));

      // Same number of entries, so a count-only check would pass. The names
      // are the point: an accountant looking for income-statement.csv would
      // not find one.
      expect(names).toHaveLength(COMPLETE_PACK_ENTRIES.length);
      expect(() => expect(names).toEqual(COMPLETE_PACK_ENTRIES)).toThrow();
    });

    it('goes red when a caveat is dropped on the way into the archive', async () => {
      const pack = await build();
      const uncaveated: AccountantPack = {
        ...pack,
        manifest: {
          ...pack.manifest,
          members: pack.manifest.members.map((member) =>
            member.id === 'general-ledger' ? { ...member, caveats: [] } : member,
          ),
        },
      };
      const archive = await archiveOf(uncaveated);

      expect(readZipEntryNames(archive)).not.toContain('general-ledger.caveats.txt');
      expect(() =>
        expect(readZipEntryText(archive, 'general-ledger.caveats.txt')).toContain(
          'no opening balance and no posting',
        ),
      ).toThrow();
    });

    it('reports which entries the archive DID contain when one is missing', async () => {
      const archive = await archiveOf(withoutDocument(await build(), 'general-ledger'));
      // A failure that only said "not found" would cost an afternoon; this
      // one names what was there instead.
      expect(() => readZipEntryText(archive, 'general-ledger.csv')).toThrow(
        /It contains: .*manifest\.csv/,
      );
    });
  });

  describe('the entry list, as a value', () => {
    it('matches what was actually written, so the list is worth reading', async () => {
      const pack = await build({ failing: ['ledger'] });
      const planned = packArchiveEntries(pack).map((entry) => entry.name);
      expect(readZipEntryNames(await archiveOf(pack))).toEqual(planned);
    });
  });
});

/** Splits a CSV line on its unquoted commas — enough for the pack's
 * output, which has no embedded newlines in a cell. */
function parseCsvLine(line: string): string[] {
  const cells: string[] = [];
  let cell = '';
  let quoted = false;
  for (let index = 0; index < line.length; index += 1) {
    const character = line[index]!;
    if (quoted) {
      if (character === '"' && line[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        cell += character;
      }
    } else if (character === '"') {
      quoted = true;
    } else if (character === ',') {
      cells.push(cell);
      cell = '';
    } else {
      cell += character;
    }
  }
  cells.push(cell);
  return cells;
}

function countUnquotedCommas(line: string): number {
  return parseCsvLine(line).length - 1;
}
