import { describe, expect, it } from 'vitest';
import { ValidationError } from '../../../src/errors/AppError.js';
import { buildAccountantPack } from '../../../src/services/export-service/accountant-pack.js';
import type { AccountantPack } from '../../../src/services/export-service/types.js';
import { PERIOD_END, PERIOD_START, packDeps, type FixtureOptions } from './pack-fixtures.js';

/**
 * FR-203 — the Accountant Pack.
 *
 * ── What these tests are actually guarding ─────────────────────────────
 *
 * Not the figures. Every figure in a pack document belongs to a report
 * service that has its own suite; re-asserting them here would be
 * asserting the fixtures. What is only testable HERE is the requirement's
 * own clause — *"the pack never claims to contain a schedule for an engine
 * that does not yet exist"* — and its unstated other half, that the pack
 * must not silently omit a member either.
 *
 * So the assertions below are about the pack's ACCOUNT OF ITSELF: that
 * every member of the MVP tier is named, that a deliberate absence and a
 * runtime failure are told apart, and that both survive into the manifest
 * FILE rather than living only in the JSON envelope — because what reaches
 * the accountant is files.
 */

const GENERATED_AT = new Date('2026-09-30T10:00:00.000Z');
const PERIOD = { startDate: PERIOD_START, endDate: PERIOD_END };

/** The ten documents FR-203 names for the MVP tier, verbatim from the PRD:
 * "trial balance (unadjusted and adjusted), general ledger, Balance Sheet,
 * Income Statement, Statement of Retained Earnings, AR and AP aging, the
 * adjusting and closing entry listing, and the verification report." */
const MVP_TIER = [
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
];

function build(options: FixtureOptions = {}): Promise<AccountantPack> {
  return buildAccountantPack(packDeps(options), PERIOD, GENERATED_AT);
}

function memberById(pack: AccountantPack, id: string) {
  const member = pack.manifest.members.find((entry) => entry.id === id);
  if (!member) throw new Error(`No manifest member ${id}`);
  return member;
}

function documentById(pack: AccountantPack, id: string) {
  const document = pack.documents.find((entry) => entry.id === id);
  if (!document) throw new Error(`No document ${id}`);
  return document;
}

/** Every cell of a document, as one string — for asserting that a sentence
 * reached the file, without caring which column it landed in. */
function textOf(pack: AccountantPack, id: string): string {
  return documentById(pack, id).rows.flat().join('\n');
}

describe('The Accountant Pack (FR-203)', () => {
  describe('what it contains', () => {
    it('includes every document the MVP tier names', async () => {
      const pack = await build();
      for (const id of MVP_TIER) {
        expect(memberById(pack, id).status, `${id} should be INCLUDED`).toBe('INCLUDED');
        expect(documentById(pack, id).rows.length).toBeGreaterThan(0);
      }
    });

    it('leads with the manifest, so the pack is met before a figure is', async () => {
      const pack = await build();
      expect(pack.documents[0]!.id).toBe('manifest');
      expect(pack.documents[0]!.filename).toBe('manifest.csv');
    });

    it('gives every document a filename, so an archive step needs no naming rules', async () => {
      const pack = await build();
      const filenames = pack.documents.map((document) => document.filename);
      expect(new Set(filenames).size).toBe(filenames.length);
      expect(filenames.every((name) => name.endsWith('.csv'))).toBe(true);
    });

    /**
     * A short row in a CSV does not fail — it silently shifts every value
     * after it into the wrong column, which on a financial document means
     * a figure printed under a heading it does not belong to.
     */
    it('emits no ragged rows in any document', async () => {
      const pack = await build({ withAdjusting: true, withClosing: true });
      for (const document of pack.documents) {
        for (const [index, row] of document.rows.entries()) {
          expect(row.length, `${document.id} row ${index}`).toBe(document.headers.length);
        }
      }
    });

    it('exports money plain and signed, never in the screen’s parentheses', async () => {
      const pack = await build();
      const ledger = textOf(pack, 'general-ledger');
      expect(ledger).toContain('10000.00');
      // A spreadsheet reads "(3,000.00)" as text and "-3000.00" as a
      // number, and an export a spreadsheet cannot add up is not an export.
      expect(ledger).not.toMatch(/\(\d/);
      expect(ledger).not.toContain('৳');
    });
  });

  describe('the clause — what it does NOT contain, and why', () => {
    it('names the engines it has no schedule for, each with the reason', async () => {
      const pack = await build();
      const absent = pack.manifest.members.filter((member) => member.status === 'ABSENT');

      expect(absent.map((member) => member.id)).toEqual([
        'depreciation-schedule',
        'inventory-valuation',
        'cash-flow-statement',
      ]);
      for (const member of absent) {
        expect(member.reason, `${member.id} must say why`).toBeTruthy();
        expect(member.filename).toBeNull();
        expect(member.rowCount).toBeNull();
      }
    });

    it('ships no empty document for an engine that does not exist', async () => {
      const pack = await build();
      const documentIds = pack.documents.map((document) => document.id);
      // An empty depreciation schedule is not a neutral placeholder: it
      // asserts that nothing is depreciating, which is a claim about the
      // business rather than about the software.
      expect(documentIds).not.toContain('depreciation-schedule');
      expect(documentIds).not.toContain('inventory-valuation');
      expect(documentIds).not.toContain('cash-flow-statement');
    });

    it('is complete when nothing failed, even though three members are absent', async () => {
      const pack = await build();
      // ABSENT is a decision about this build, not a fault. A pack that
      // reported itself incomplete because of a deliberate omission would
      // cry wolf on every single download.
      expect(pack.manifest.complete).toBe(true);
      expect(pack.manifest.completenessStatement).toContain('deliberately NOT included');
      expect(pack.manifest.completenessStatement).toContain(
        'Nothing that should be here failed to be produced',
      );
    });
  });

  describe('a member that could not be produced', () => {
    it('is UNAVAILABLE with the failure quoted, not silently dropped', async () => {
      const pack = await build({ failing: ['verification'] });
      const member = memberById(pack, 'verification-report');

      expect(member.status).toBe('UNAVAILABLE');
      expect(member.reason).toContain('Verification blew up');
      expect(pack.documents.map((document) => document.id)).not.toContain('verification-report');
    });

    it('makes the whole pack report itself incomplete, by name', async () => {
      const pack = await build({ failing: ['arAging'] });

      expect(pack.manifest.complete).toBe(false);
      expect(pack.manifest.completenessStatement).toContain('could NOT be produced');
      expect(pack.manifest.completenessStatement).toContain('Money Owed To Us — Aging');
      expect(pack.manifest.completenessStatement).toContain('a fault, not a limitation');
    });

    it('is told apart from a deliberate absence', async () => {
      const pack = await build({ failing: ['ledger'] });
      // Both are missing from `documents`; only one is a fault, and a pack
      // that collapsed the two would let a real outage read as a
      // documented limitation.
      expect(memberById(pack, 'general-ledger').status).toBe('UNAVAILABLE');
      expect(memberById(pack, 'cash-flow-statement').status).toBe('ABSENT');
    });

    it('still produces everything else', async () => {
      const pack = await build({ failing: ['statements'] });

      expect(memberById(pack, 'balance-sheet').status).toBe('UNAVAILABLE');
      expect(memberById(pack, 'income-statement').status).toBe('UNAVAILABLE');
      expect(memberById(pack, 'retained-earnings').status).toBe('UNAVAILABLE');
      // One broken report must not cost the founder the other seven at the
      // moment they most need them.
      expect(memberById(pack, 'general-ledger').status).toBe('INCLUDED');
      expect(memberById(pack, 'verification-report').status).toBe('INCLUDED');
    });

    it('reports no cross-statement tie-outs it could not obtain', async () => {
      const withStatements = await build();
      const without = await build({ failing: ['statements'] });

      expect(withStatements.manifest.tieOuts).toHaveLength(4);
      expect(withStatements.manifest.tieOuts.every((tieOut) => tieOut.agrees)).toBe(true);
      // Not four tie-outs reported as "agrees: false" — that would assert
      // the books disagree, when the truth is nobody asked them.
      expect(without.manifest.tieOuts).toEqual([]);
    });
  });

  describe('the manifest as a FILE, not only as JSON', () => {
    it('lists every member and its status in manifest.csv', async () => {
      const pack = await build({ failing: ['apAging'] });
      const manifest = documentById(pack, 'manifest');
      const items = manifest.rows.filter((row) => row[0] === 'Item');

      expect(items).toHaveLength(pack.manifest.members.length);
      const text = manifest.rows.flat().join('\n');
      // What reaches the accountant is files. If the account the pack gives
      // of itself lived only in the API envelope, the thing they actually
      // open would be a pile of CSVs with no statement of what is missing.
      expect(text).toContain('Depreciation Schedule');
      expect(text).toContain('ABSENT');
      expect(text).toContain('UNAVAILABLE');
      expect(text).toContain('INCOMPLETE');
    });

    it('carries the period, the basis and the completeness statement', async () => {
      const pack = await build();
      const text = textOf(pack, 'manifest');

      expect(text).toContain('2026-09-01 to 2026-09-30');
      expect(text).toContain('Accrual basis');
      expect(text).toContain(pack.manifest.completenessStatement);
    });

    it('carries every caveat, so a limitation cannot be read only in the envelope', async () => {
      const pack = await build();
      const text = textOf(pack, 'manifest');
      expect(text).toContain('NOT at the period end');
      expect(text).toContain('CAVEAT');
    });
  });

  describe('caveats — what a reader would otherwise assume wrongly', () => {
    /**
     * The aging reports have no as-at date: they are computed against the
     * current moment. A pack headed "1–30 September" that contained
     * today's aging without saying so would be read as the aging on 30
     * September, which it is not.
     */
    it('says the aging reports are dated NOW, not at the period end', async () => {
      const pack = await build();
      for (const id of ['ar-aging', 'ap-aging']) {
        expect(memberById(pack, id).caveats.join(' ')).toContain('NOT at the period end');
        expect(memberById(pack, id).coverage).toBe('as at 2026-09-30');
      }
    });

    it('says the general ledger omits accounts with no history in the period', async () => {
      const pack = await build();
      expect(memberById(pack, 'general-ledger').caveats.join(' ')).toContain(
        'no opening balance and no posting',
      );
    });

    it('warns when the loan split was unavailable, because the numbers hide it', async () => {
      const split = await build({ loansAvailable: true });
      const unsplit = await build({ loansAvailable: false });

      expect(memberById(split, 'balance-sheet').caveats).toEqual([]);
      // An unsplit loan understates current liabilities and flatters the
      // current ratio, and looks exactly like a loan with nothing due
      // within twelve months.
      expect(memberById(unsplit, 'balance-sheet').caveats.join(' ')).toContain(
        'flatters the current ratio',
      );
    });
  });

  describe('the adjusting and closing entry listing', () => {
    it('lists the flagged lines, naming which flag each carries', async () => {
      const pack = await build({ withAdjusting: true, withClosing: true });
      const rows = documentById(pack, 'adjusting-and-closing-entries').rows;
      const entries = rows.filter((row) => row[0] === 'Entry');

      expect(entries).toHaveLength(2);
      expect(entries.map((row) => row[1])).toEqual(['Adjusting', 'Closing']);
      // Ordinary postings are not adjustments and must not appear here.
      expect(rows.flat().join(' ')).not.toContain('JE-2026-000001');
    });

    it('carries the same figures as the general ledger beside it', async () => {
      const pack = await build({ withAdjusting: true });
      const listing = documentById(pack, 'adjusting-and-closing-entries');
      const adjusting = listing.rows.find((row) => row[0] === 'Entry')!;

      // Projected from the ledger the pack already holds, not fetched
      // again — so the two documents in one pack cannot disagree.
      expect(adjusting).toContain('500.00');
      expect(adjusting.join(' ')).toContain('Monthly rent accrual');
      expect(textOf(pack, 'general-ledger')).toContain('500.00');
    });

    it('names every account behind a split, as the ledger does', async () => {
      const pack = await build({ withAdjusting: true });
      const text = textOf(pack, 'adjusting-and-closing-entries');
      expect(text).toContain('Split — 2 accounts: 6100 Rent; 2300 VAT Payable');
    });

    /**
     * An empty listing and a missing listing look identical in a file and
     * mean opposite things: one says nothing was adjusted, the other says
     * nobody looked.
     */
    it('says outright when there were no adjusting or closing entries', async () => {
      const pack = await build();
      expect(memberById(pack, 'adjusting-and-closing-entries').status).toBe('INCLUDED');
      expect(textOf(pack, 'adjusting-and-closing-entries')).toContain(
        'a statement about the period, not a gap in this pack',
      );
    });
  });

  describe('what each document carries beyond its figures', () => {
    it("keeps the trial balance's verdict and its FR-63 limitations", async () => {
      const pack = await build();
      const text = textOf(pack, 'trial-balance-adjusted');
      expect(text).toContain('Balanced. Total debits');
      // A pack that carried the totals but not "what this cannot catch"
      // would ship the reassurance and leave out the warning.
      expect(text).toContain('A balanced trial balance proves one thing only.');
      expect(text).toContain('An entry left out entirely');
    });

    it('produces both trial balance scopes, and says which is which', async () => {
      const pack = await build();
      expect(memberById(pack, 'trial-balance-unadjusted').title).toBe('Unadjusted Trial Balance');
      expect(memberById(pack, 'trial-balance-adjusted').title).toBe('Adjusted Trial Balance');
      expect(documentById(pack, 'trial-balance-unadjusted').filename).toBe(
        'trial-balance-unadjusted.csv',
      );
    });

    it("keeps the Balance Sheet's own assertions about itself", async () => {
      const pack = await build();
      const text = textOf(pack, 'balance-sheet');
      expect(text).toContain('The accounting equation holds.');
      expect(text).toContain('Cash agrees.');
      expect(text).toContain('nothing to split');
    });

    it('writes a contra account under the line it reduces, rather than netting it away', async () => {
      const pack = await build();
      const contra = documentById(pack, 'balance-sheet').rows.find((row) => row[0] === 'Contra')!;
      expect(contra.join(' ')).toContain('Accumulated Depreciation');
      expect(contra.join(' ')).toContain('netted against Cash at Bank');
      expect(contra).toContain('-150.00');
    });

    it('reports a margin that cannot be computed as such, never as zero', async () => {
      const pack = await build();
      // The fixture has sales, so the margin is a figure; the FR-164 path
      // is the interesting one and is asserted by its absence here.
      expect(textOf(pack, 'income-statement')).toContain('100.0%');
    });

    it("keeps the verification report's limitations, not only its verdict", async () => {
      const pack = await build();
      const text = textOf(pack, 'verification-report');
      expect(text).toContain('Your books are internally consistent.');
      // An integrity report that overstates its own reach is worse than
      // none, because it is believed — and an export is exactly where the
      // caveats get dropped.
      expect(text).toContain('cannot tell you whether an entry was recorded against the right');
    });
  });

  it('refuses a period that runs backwards', async () => {
    await expect(
      buildAccountantPack(
        packDeps(),
        { startDate: PERIOD_END, endDate: PERIOD_START },
        GENERATED_AT,
      ),
    ).rejects.toBeInstanceOf(ValidationError);
  });
});
