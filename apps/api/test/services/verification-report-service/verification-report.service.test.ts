import { describe, expect, it } from 'vitest';
import { VerificationReportServiceImpl } from '../../../src/services/verification-report-service/verification-report.service.js';
import { generateId } from '../../../src/lib/id.js';
import {
  bypassTriggersForTest,
  createTestMoneyAccount,
  getSeededAccount,
  getSeededFounders,
  insertJournalEntry,
  insertJournalLine,
  isLiveDatabaseAvailable,
  withRollback,
} from '../../helpers/db-test.js';

const dbAvailable = await isLiveDatabaseAvailable();

/**
 * The user-facing Verification Report (FR-192, FR-193).
 *
 * The engine itself is tested exhaustively elsewhere. What is tested HERE is
 * the promise the report makes to a user: that it answers "are my books OK?"
 * honestly, in their language, and never claims more than it verified.
 */

/** Every word a Simple-Mode surface may not contain (GAC-06). Matched with
 * word boundaries so "credit note" is caught while "accredited" is not. */
const ACCOUNTING_JARGON = [
  /\bdebit(s|ed|ing)?\b/i,
  /\bcredit(s|ed|ing)?\b/i,
  /\bjournal\b/i,
  /\bledger\b/i,
  /\bT-account\b/i,
  /\b\d{4}\b/, // a bare four-digit account code
];

describe.runIf(dbAvailable)('VerificationReportService (live database)', () => {
  it('reports a clean bill of health in plain language when everything passes', async () => {
    await withRollback(async (tx) => {
      // A money location has to exist for the money-balance check to have
      // anything to verify — on a completely empty database it reports
      // WARNING ("nothing configured yet"), which is a different verdict
      // from PASS and would make this test assert the wrong headline.
      await createTestMoneyAccount(tx, { name: 'Verification Report Bank' });

      const report = await new VerificationReportServiceImpl(tx).run();

      expect(report.failed).toBe(0);
      expect(report.overallStatus).toBe('PASS');
      expect(report.headline).toBe('Your books are internally consistent.');
      expect(report.findings.length).toBeGreaterThan(0);
      // Prose on a PASS too — a user who only ever sees an explanation when
      // something is broken learns to fear the page.
      for (const f of report.findings) {
        expect(f.plainLanguage.length).toBeGreaterThan(0);
        expect(f.title.length).toBeGreaterThan(0);
      }
    });
  });

  it('states what the checks CANNOT catch, even when everything passes (AC-078, FR-63)', async () => {
    await withRollback(async (tx) => {
      const report = await new VerificationReportServiceImpl(tx).run();

      // This is the honesty requirement, and it is why it is asserted on a
      // PASSING report specifically: a clean result that implied more than
      // it proved would be worse than no result, because it is believed.
      expect(report.limitations.length).toBeGreaterThanOrEqual(3);
      const all = report.limitations.join(' ').toLowerCase();
      expect(all).toContain('wrong customer, supplier or category');
      expect(all).toContain('left out entirely');
      expect(all).toContain('twice');
    });
  });

  /** Every string a user can read on the report, as one blob. */
  function userVisibleText(report: {
    headline: string;
    summary: string;
    limitations: string[];
    findings: { title: string; plainLanguage: string }[];
  }): string {
    return [
      report.headline,
      report.summary,
      ...report.limitations,
      ...report.findings.flatMap((f) => [f.title, f.plainLanguage]),
    ].join('\n');
  }

  function expectNoJargon(text: string): void {
    for (const pattern of ACCOUNTING_JARGON) {
      expect(
        pattern.test(text),
        `Simple-Mode text must not contain ${pattern} — found in:\n${text}`,
      ).toBe(false);
    }
  }

  it('uses no accounting vocabulary anywhere in its user-facing text (GAC-06)', async () => {
    await withRollback(async (tx) => {
      const report = await new VerificationReportServiceImpl(tx).run();
      expectNoJargon(userVisibleText(report));
    });
  });

  /**
   * The same guarantee, on the reports that actually need it.
   *
   * The test above only ever exercised PASSING checks, and a passing check
   * returns prose from the wording table by construction. So it proved the
   * table's `pass` strings are clean and nothing else — every `fail` string
   * and, more importantly, every check with NO table entry went unexercised.
   * Those are exactly the strings a user meets on the worst day they will
   * ever have with this product.
   *
   * The fallback in `toFinding` hands an unworded check the ENGINE's own
   * message, which is written for whoever debugs the ledger: it names
   * retained earnings, net income and distributions, and prints account
   * codes and period dates. That fallback is correct and stays — degrading
   * is better than hiding a finding — but it means an unworded check is a
   * silent GAC-06 breach that only shows up when something is already wrong.
   *
   * So this drives real failures and asserts the same rule against them.
   */
  it('uses no accounting vocabulary when checks FAIL, including the two closing checks (GAC-06)', async () => {
    await withRollback(async (tx) => {
      const founders = await getSeededFounders(tx);
      const revenue = await getSeededAccount(tx, '4100');
      const receivable = await getSeededAccount(tx, '1200');

      // A CLOSED month with live sales still sitting in it. One setup, two
      // distinct failures, and they are the two the wording table used to
      // miss:
      //   - temporary-accounts-zero-after-close: the revenue account is not
      //     zero for a closed period, so the month was never swept.
      //   - retained-earnings-roll-forward: that month made a profit and
      //     the profit kept in the business did not move by it.
      const periodStart = new Date('2026-03-01T00:00:00.000Z');
      const periodEnd = new Date('2026-03-31T00:00:00.000Z');
      await tx.fiscalPeriod.create({
        data: {
          id: generateId(),
          periodStart,
          periodEnd,
          status: 'CLOSED',
        },
      });

      // Triggers suspended: Trigger 10 refuses ordinary postings into a
      // CLOSED period, which is the rule working correctly. The corrupt
      // state this check exists to catch can only be reached around it.
      await bypassTriggersForTest(tx);
      const entry = await insertJournalEntry(tx, {
        entryType: 'REVENUE',
        entryDate: new Date('2026-03-15T00:00:00.000Z'),
        createdByFounderId: founders.all[0]!.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: entry.id,
        accountId: receivable.id,
        debit: '7500.00',
      });
      await insertJournalLine(tx, {
        journalEntryId: entry.id,
        accountId: revenue.id,
        credit: '7500.00',
      });

      const report = await new VerificationReportServiceImpl(tx).run();

      // The setup has to actually have broken something, or this asserts
      // cleanliness on a clean report and proves nothing.
      expect(report.overallStatus).toBe('FAIL');
      const failedIds = report.findings.filter((f) => f.status === 'FAIL').map((f) => f.id);
      expect(failedIds).toContain('temporary-accounts-zero-after-close');
      expect(failedIds).toContain('retained-earnings-roll-forward');

      // Both now speak to the user rather than falling back to engine text.
      for (const id of ['temporary-accounts-zero-after-close', 'retained-earnings-roll-forward']) {
        const finding = report.findings.find((f) => f.id === id);
        expect(finding?.plainLanguage.length).toBeGreaterThan(40);
        // The fallback path returns the engine's `message`; the wording
        // path returns prose. Asserting the title changed is what tells the
        // two apart — the engine's name for both cites its invariant ids.
        expect(finding?.title).not.toMatch(/INV-\d|TR-[A-Z]/);
      }

      expectNoJargon(userVisibleText(report));
    });
  });

  it('says plainly what is wrong when a check fails, and does not claim a pass', async () => {
    await withRollback(async (tx) => {
      const f = await getSeededFounders(tx);
      const expense = await getSeededAccount(tx, '6900');

      // Manufacture a genuine imbalance. Trigger 1 is deferred and only
      // fires at commit, so an uncommitted one-sided entry is exactly the
      // corrupt state the engine exists to catch.
      const entry = await insertJournalEntry(tx, {
        entryType: 'EXPENSE',
        createdByFounderId: f.all[0]!.id,
      });
      await insertJournalLine(tx, {
        journalEntryId: entry.id,
        accountId: expense.id,
        debit: '400.00',
      });

      const report = await new VerificationReportServiceImpl(tx).run();

      expect(report.overallStatus).toBe('FAIL');
      expect(report.failed).toBeGreaterThan(0);
      expect(report.headline).toBe('Something in your books does not add up.');

      const failed = report.findings.filter((x) => x.status === 'FAIL');
      expect(failed.length).toBeGreaterThan(0);
      // The failure text must tell the user what it means for them, not
      // merely that a named internal check returned false.
      for (const finding of failed) {
        expect(finding.plainLanguage.length).toBeGreaterThan(40);
      }
    });
  });

  it('never silently drops a check the wording table has not caught up with', async () => {
    await withRollback(async (tx) => {
      const report = await new VerificationReportServiceImpl(tx).run();
      // Every finding carries an id and a status regardless of whether
      // bespoke prose exists for it. A check that vanished from the report
      // would let it claim a clean bill of health it never verified.
      for (const finding of report.findings) {
        expect(finding.id).toBeTruthy();
        expect(['PASS', 'FAIL', 'WARNING']).toContain(finding.status);
      }
      expect(report.passed + report.failed + report.warnings).toBe(report.findings.length);
    });
  });

  it('does not re-check or second-guess the engine — it re-words it (A4)', async () => {
    await withRollback(async (tx) => {
      const expense = await getSeededAccount(tx, '6900');

      // A line pointing at no entry at all: detectable only by the engine's
      // own orphan sweep, and only reachable with triggers suspended.
      await bypassTriggersForTest(tx);
      await insertJournalLine(tx, {
        journalEntryId: '00000000-0000-7000-8000-000000000000',
        accountId: expense.id,
        debit: '125.00',
      });

      const report = await new VerificationReportServiceImpl(tx).run();
      // The report surfaces the engine's verdict verbatim in meaning. It
      // must not soften a FAIL into a warning, or recompute its own opinion
      // — the engine is deliberately independent of production code, and a
      // second opinion computed here would quietly undo that.
      expect(report.overallStatus).toBe('FAIL');
    });
  });
});
