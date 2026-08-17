import type { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { eventBus } from '../../../src/events/event-bus.js';
import { generateId } from '../../../src/lib/id.js';
import { PrismaImportUnitOfWork } from '../../../src/repositories/import-unit-of-work/import-unit-of-work.js';
import { ImportServiceImpl } from '../../../src/services/import-service/import.service.js';
import {
  checkDeferredConstraintsNow,
  createTestMoneyAccount,
  getSeededFounders,
  isLiveDatabaseAvailable,
  withRollback,
} from '../../helpers/db-test.js';
import { txAsClient } from '../../helpers/tx-as-client.js';

const dbAvailable = await isLiveDatabaseAvailable();

/**
 * THE SCENARIO SUITE FOR THE CSV IMPORTER (FR-200, PRD §33).
 *
 * Every expected figure below is worked out by hand in the comment above
 * the test that asserts it (rule R-06). Nothing here asserts that the
 * importer agrees with itself.
 *
 * ── How this is wired to the test transaction ──────────────────────────
 *
 * `PrismaImportUnitOfWork` takes a client, and `txAsClient(tx)` makes the
 * test's open transaction look like one — so the importer's own
 * `$transaction` runs against the SAME transaction the test rolls back,
 * rather than committing to the worker's database. Everything else is the
 * production object: the real handlers, the real Journal Posting Service,
 * the real repositories, and every database trigger live.
 */

const BANK = 'Import Test Bank';

async function makeService(tx: Prisma.TransactionClient) {
  const { maruf } = await getSeededFounders(tx);
  const service = new ImportServiceImpl(new PrismaImportUnitOfWork(txAsClient(tx)), eventBus);
  return { service, founderId: maruf.id };
}

/** Every kind's `commit` takes the same shape; declared once so a test says
 * what it is about rather than how it calls a method. */
function file(kind: string, csv: string) {
  return { kind: kind as never, fileName: `${kind.toLowerCase()}.csv`, csvContent: csv };
}

describe.runIf(dbAvailable)('CSV importer — chart of accounts (FR-200)', () => {
  /**
   * ── THE FILE ────────────────────────────────────────────────────────
   *   Account Code,Account Name,Type,Parent
   *   7500,Grant Income,REVENUE,
   *   7510,Government Grants,REVENUE,7500
   *
   * ── BY HAND ─────────────────────────────────────────────────────────
   * Two categories created. Neither names a liquidity, income-statement or
   * cash-flow class, so both take the REVENUE defaults the chart of
   * accounts service applies to a hand-created account: income statement
   * OPERATING, cash flow OPERATING, liquidity none. 7510 sits under 7500,
   * whose id does not exist until this same file creates it.
   */
  it('creates the categories, with the same defaults a hand-created one gets', async () => {
    await withRollback(async (tx) => {
      const { service, founderId } = await makeService(tx);
      const result = await service.commit({
        ...file(
          'CHART_OF_ACCOUNTS',
          'Account Code,Account Name,Type,Parent\n' +
            '7500,Grant Income,REVENUE,\n' +
            '7510,Government Grants,REVENUE,7500\n',
        ),
        createdByFounderId: founderId,
      });

      expect(result.blocked).toBe(false);
      expect(result.createdCount).toBe(2);

      const parent = await tx.account.findUniqueOrThrow({ where: { code: '7500' } });
      const child = await tx.account.findUniqueOrThrow({ where: { code: '7510' } });
      expect(parent.name).toBe('Grant Income');
      expect(parent.type).toBe('REVENUE');
      expect(parent.incomeStatementClass).toBe('OPERATING');
      expect(parent.cashFlowClass).toBe('OPERATING');
      expect(parent.liquidityClass).toBeNull();
      // The parent was created by this same file, so ordering inside the
      // import is what makes this id exist.
      expect(child.parentAccountId).toBe(parent.id);
    });
  });

  it('detects the columns whatever the exporting software called them', async () => {
    await withRollback(async (tx) => {
      const { service } = await makeService(tx);
      const preview = service.preview(
        file('CHART_OF_ACCOUNTS', 'ACCT_NO,ACCOUNT NAME,Account Type\n7500,Grant Income,REVENUE\n'),
      );
      expect(preview.detected).toMatchObject({
        code: 'ACCT_NO',
        name: 'ACCOUNT NAME',
        type: 'Account Type',
      });
      expect(preview.unmatchedRequired).toEqual([]);
      // The preview reads the sample rows THROUGH the mapping — the only
      // way a user can check a mapping is against their own data.
      expect(preview.sampleRows[0]).toMatchObject({ code: '7500', name: 'Grant Income' });
    });
  });

  /** PROOF that the code-clash check can fail (R-09). 1100 is seeded. */
  it('refuses a code the books already use, naming what holds it', async () => {
    await withRollback(async (tx) => {
      const { service } = await makeService(tx);
      const plan = await service.dryRun(
        file('CHART_OF_ACCOUNTS', 'Code,Name,Type\n1100,My Bank,ASSET\n'),
      );
      expect(plan.blocked).toBe(true);
      expect(plan.issues[0]!.message).toMatch(/already in use by/);
      expect(plan.issues[0]!.rowNumber).toBe(2);
    });
  });

  /** PROOF that the in-file duplicate check can fail (R-09). */
  it('refuses the same code twice in one file, pointing at the earlier row', async () => {
    await withRollback(async (tx) => {
      const { service } = await makeService(tx);
      const plan = await service.dryRun(
        file(
          'CHART_OF_ACCOUNTS',
          'Code,Name,Type\n7500,Grant Income,REVENUE\n7500,Grants,REVENUE\n',
        ),
      );
      expect(plan.blocked).toBe(true);
      expect(plan.issues.some((i) => /also appears on row 2/.test(i.message))).toBe(true);
    });
  });

  /** PROOF that the parent-kind check can fail (R-09). */
  it('refuses a category sitting under one of a different kind', async () => {
    await withRollback(async (tx) => {
      const { service } = await makeService(tx);
      const plan = await service.dryRun(
        file('CHART_OF_ACCOUNTS', 'Code,Name,Type,Parent\n7500,Grant Income,REVENUE,1100\n'),
      );
      expect(plan.blocked).toBe(true);
      expect(plan.issues[0]!.message).toMatch(/only sit under one of its own kind/);
    });
  });
});

describe.runIf(dbAvailable)('CSV importer — customers and suppliers (FR-200)', () => {
  it('creates customers, and keeps the column default when the file says nothing', async () => {
    await withRollback(async (tx) => {
      const { service, founderId } = await makeService(tx);
      const result = await service.commit({
        ...file(
          'CLIENTS',
          'Customer Name,Company,Email,Payment Terms\n' +
            'Nusrat Rahman,Rahman Traders,nusrat@example.com,30\n' +
            'Karim Textiles,,,\n',
        ),
        createdByFounderId: founderId,
      });

      expect(result.createdCount).toBe(2);
      const nusrat = await tx.client.findFirstOrThrow({ where: { name: 'Nusrat Rahman' } });
      expect(nusrat.companyName).toBe('Rahman Traders');
      expect(nusrat.paymentTermDays).toBe(30);
      // FR-70's column default, not a number this importer chose: the file
      // said nothing, so the product's own answer to "no terms agreed"
      // stands.
      const karim = await tx.client.findFirstOrThrow({ where: { name: 'Karim Textiles' } });
      expect(karim.paymentTermDays).toBe(15);
      expect(karim.creditLimit).toBeNull();
    });
  });

  it('imports a row whose optional data is malformed, and says what it dropped', async () => {
    await withRollback(async (tx) => {
      const { service, founderId } = await makeService(tx);
      // §33's "forgiving", exactly: a bad email must not stop the import,
      // and an email the importer invented would be worse than none.
      const result = await service.commit({
        ...file('VENDORS', 'Supplier,Email,Payment Terms\nDhaka Supplies,not-an-email,soon\n'),
        createdByFounderId: founderId,
      });

      expect(result.blocked).toBe(false);
      expect(result.createdCount).toBe(1);
      expect(result.warningCount).toBe(2);
      expect(result.issues.map((i) => i.field).sort()).toEqual(['email', 'paymentTermDays']);
      const vendor = await tx.vendor.findFirstOrThrow({ where: { name: 'Dhaka Supplies' } });
      expect(vendor.email).toBeNull();
      expect(vendor.paymentTermDays).toBe(15);
    });
  });

  it('refuses a row with no name, because nothing could ever find it again', async () => {
    await withRollback(async (tx) => {
      const { service } = await makeService(tx);
      const plan = await service.dryRun(file('CLIENTS', 'Customer Name,Phone\n,01711000000\n'));
      expect(plan.blocked).toBe(true);
      expect(plan.issues[0]!.field).toBe('name');
    });
  });
});

describe.runIf(dbAvailable)('CSV importer — opening balances (FR-200, FR-06)', () => {
  /**
   * ── THE FILE ────────────────────────────────────────────────────────
   *   As at,Account,Debit,Credit,Bank
   *   2027-01-01,1100,300000,,Import Test Bank
   *   2027-01-01,3100,,250000,
   *
   * ── BY HAND ─────────────────────────────────────────────────────────
   *   Debits  300,000
   *   Credits 250,000
   *   Difference 50,000 on the DEBIT side, so the entry is short a credit
   *   of 50,000 — which goes to Opening Balance Suspense (FR-06/AC-189).
   *   The whole file becomes ONE entry of THREE lines, and it balances at
   *   300,000 on each side.
   */
  it('posts the whole file as one entry, parking the difference in suspense', async () => {
    await withRollback(async (tx) => {
      const { service, founderId } = await makeService(tx);
      await createTestMoneyAccount(tx, { name: BANK });

      const result = await service.commit({
        ...file(
          'OPENING_BALANCES',
          'As at,Account,Debit,Credit,Bank\n' +
            `2027-01-01,1100,300000,,${BANK}\n` +
            '2027-01-01,3100,,250000,\n',
        ),
        createdByFounderId: founderId,
      });
      await checkDeferredConstraintsNow(tx);

      expect(result.journalEntryIds).toHaveLength(1);
      // Not balancing is allowed and is reported, never refused — a
      // migrating business's own prior books often do not balance, and
      // refusing would leave it with no way in.
      expect(result.blocked).toBe(false);
      expect(result.issues.some((i) => /50000.00 out/.test(i.message))).toBe(true);

      const entry = await tx.journalEntry.findUniqueOrThrow({
        where: { id: result.journalEntryIds[0]! },
        include: { lines: true },
      });
      expect(entry.entryType).toBe('OPENING_BALANCE');
      expect(entry.lines).toHaveLength(3);
      const debits = entry.lines.reduce((sum, l) => sum + Number(l.debit), 0);
      const credits = entry.lines.reduce((sum, l) => sum + Number(l.credit), 0);
      expect(debits).toBe(300000);
      expect(credits).toBe(300000);

      // The bank line names the money location, so the location's own
      // balance starts correct rather than only the category's (INV-10).
      const bankLine = entry.lines.find((l) => Number(l.debit) === 300000)!;
      expect(bankLine.moneyAccountId).not.toBeNull();
    });
  });

  /** PROOF that the money-location pairing check can fail (R-09). */
  it('refuses an opening bank balance that does not say which bank', async () => {
    await withRollback(async (tx) => {
      const { service } = await makeService(tx);
      const plan = await service.dryRun(
        file('OPENING_BALANCES', 'As at,Account,Debit,Credit\n2027-01-01,1100,300000,\n'),
      );
      expect(plan.blocked).toBe(true);
      expect(plan.issues.some((i) => i.field === 'moneyAccountName')).toBe(true);
    });
  });

  it('refuses rows carrying more than one date — a position is one day', async () => {
    await withRollback(async (tx) => {
      const { service } = await makeService(tx);
      await createTestMoneyAccount(tx, { name: BANK });
      const plan = await service.dryRun(
        file(
          'OPENING_BALANCES',
          'As at,Account,Debit,Credit,Bank\n' +
            `2027-01-01,1100,300000,,${BANK}\n` +
            '2027-02-01,3100,,300000,\n',
        ),
      );
      expect(plan.blocked).toBe(true);
      expect(plan.issues.some((i) => /more than one date/.test(i.message))).toBe(true);
    });
  });
});

describe.runIf(dbAvailable)('CSV importer — historical transactions (FR-200)', () => {
  const TWO_ENTRIES =
    'Reference,Date,Narration,Account,Debit,Credit,Bank\n' +
    `TXN-1,2027-03-05,Consulting fee received,1100,50000,,${BANK}\n` +
    'TXN-1,2027-03-05,Consulting fee received,4100,,50000,\n' +
    'TXN-2,2027-03-07,Office rent,6100,18000,,\n' +
    `TXN-2,2027-03-07,Office rent,1100,,18000,${BANK}\n`;

  /**
   * ── BY HAND ─────────────────────────────────────────────────────────
   *   TXN-1  Dr 1100 Bank 50,000   Cr 4100 Revenue 50,000
   *   TXN-2  Dr 6100 Rent 18,000   Cr 1100 Bank    18,000
   *
   *   Two entries, four lines. Bank: +50,000 − 18,000 = 32,000.
   *   Revenue 50,000 credit. Rent 18,000 debit.
   */
  it('groups rows into entries by reference, and posts them through the ledger', async () => {
    await withRollback(async (tx) => {
      const { service, founderId } = await makeService(tx);
      const money = await createTestMoneyAccount(tx, { name: BANK });

      const result = await service.commit({
        ...file('TRANSACTIONS', TWO_ENTRIES),
        createdByFounderId: founderId,
      });
      await checkDeferredConstraintsNow(tx);

      expect(result.createdCount).toBe(4);
      expect(result.journalEntryIds).toHaveLength(2);

      const lines = await tx.journalLine.findMany({
        where: { journalEntryId: { in: [...result.journalEntryIds] } },
        include: { account: true },
      });
      expect(lines).toHaveLength(4);
      const bankMovement = lines
        .filter((line) => line.account.code === '1100')
        .reduce((sum, line) => sum + Number(line.debit) - Number(line.credit), 0);
      expect(bankMovement).toBe(32000);
      expect(
        lines.filter((l) => l.account.code === '4100').reduce((s, l) => s + Number(l.credit), 0),
      ).toBe(50000);
      expect(
        lines.filter((l) => l.account.code === '6100').reduce((s, l) => s + Number(l.debit), 0),
      ).toBe(18000);

      // Every cash line names the money location it moved through — the
      // pairing INV-10 rests on.
      for (const line of lines.filter((l) => l.account.code === '1100')) {
        expect(line.moneyAccountId).toBe(money.id);
      }
    });
  });

  it('stamps every entry with one source id, so the import can be reversed as a unit', async () => {
    await withRollback(async (tx) => {
      const { service, founderId } = await makeService(tx);
      await createTestMoneyAccount(tx, { name: BANK });

      const result = await service.commit({
        ...file('TRANSACTIONS', TWO_ENTRIES),
        createdByFounderId: founderId,
      });
      await checkDeferredConstraintsNow(tx);

      // §33's "reversible as a unit", through the mechanism the schema
      // already documents for it (TR-TXN-04): entries produced by one action
      // share a sourceType/sourceId, and `findManyBySource` is what finds
      // them again.
      const entries = await tx.journalEntry.findMany({
        where: { sourceType: 'IMPORT', sourceId: result.importRunId },
      });
      expect(entries).toHaveLength(2);
      expect(entries.every((entry) => entry.entryType === 'MANUAL_JOURNAL')).toBe(true);
    });
  });

  /** PROOF that the balance check can fail (R-09). */
  it('refuses a transaction whose two sides do not add up, and says by how much', async () => {
    await withRollback(async (tx) => {
      const { service } = await makeService(tx);
      await createTestMoneyAccount(tx, { name: BANK });
      const plan = await service.dryRun(
        file(
          'TRANSACTIONS',
          'Reference,Date,Account,Debit,Credit,Bank\n' +
            `TXN-1,2027-03-05,1100,50000,,${BANK}\n` +
            'TXN-1,2027-03-05,4100,,45000,\n',
        ),
      );
      expect(plan.blocked).toBe(true);
      expect(plan.issues.some((i) => /difference of 5000.00/.test(i.message))).toBe(true);
    });
  });

  /** PROOF that the one-sided-transaction check can fail (R-09). */
  it('refuses a reference that appears on one row only', async () => {
    await withRollback(async (tx) => {
      const { service } = await makeService(tx);
      const plan = await service.dryRun(
        file('TRANSACTIONS', 'Reference,Date,Account,Debit,Credit\nTXN-9,2027-03-05,4100,,50000\n'),
      );
      expect(plan.blocked).toBe(true);
      expect(plan.issues.some((i) => /one row only/.test(i.message))).toBe(true);
    });
  });

  /** PROOF that the unknown-category check can fail (R-09). */
  it('refuses a category that does not exist, and says to import the chart first', async () => {
    await withRollback(async (tx) => {
      const { service } = await makeService(tx);
      const plan = await service.dryRun(
        file(
          'TRANSACTIONS',
          'Reference,Date,Account,Debit,Credit\n' +
            'TXN-1,2027-03-05,9999,50000,\n' +
            'TXN-1,2027-03-05,4100,,50000\n',
        ),
      );
      expect(plan.blocked).toBe(true);
      expect(plan.issues.some((i) => /no category 9999/.test(i.message))).toBe(true);
    });
  });

  /** PROOF that the money-location pairing check can fail in both directions. */
  it('refuses a cash line with no money location, and a money location on a non-cash line', async () => {
    await withRollback(async (tx) => {
      const { service } = await makeService(tx);
      await createTestMoneyAccount(tx, { name: BANK });
      const plan = await service.dryRun(
        file(
          'TRANSACTIONS',
          'Reference,Date,Account,Debit,Credit,Bank\n' +
            'TXN-1,2027-03-05,1100,50000,,\n' +
            `TXN-1,2027-03-05,4100,,50000,${BANK}\n`,
        ),
      );
      expect(plan.blocked).toBe(true);
      expect(plan.issues.some((i) => /has to say WHICH bank/.test(i.message))).toBe(true);
      expect(plan.issues.some((i) => /not money you hold/.test(i.message))).toBe(true);
    });
  });

  it('posts in date order, so a file listing payments before the receipts still lands', async () => {
    await withRollback(async (tx) => {
      const { service, founderId } = await makeService(tx);
      await createTestMoneyAccount(tx, { name: BANK });

      // The payment is written FIRST in the file and dated SECOND. Posted in
      // file order it would take the bank below zero and BR-19 would reject
      // it — a valid history refused because of the order somebody typed it
      // in. Posted in date order, which is the order the money moved, it is
      // fine.
      const result = await service.commit({
        ...file(
          'TRANSACTIONS',
          'Reference,Date,Account,Debit,Credit,Bank\n' +
            'TXN-B,2027-03-09,6100,18000,,\n' +
            `TXN-B,2027-03-09,1100,,18000,${BANK}\n` +
            `TXN-A,2027-03-05,1100,50000,,${BANK}\n` +
            'TXN-A,2027-03-05,4100,,50000,\n',
        ),
        createdByFounderId: founderId,
      });
      await checkDeferredConstraintsNow(tx);
      expect(result.journalEntryIds).toHaveLength(2);
    });
  });
});

describe.runIf(dbAvailable)('CSV importer — the fiscal period lock (TR-PER-01)', () => {
  async function closeMarch(tx: Prisma.TransactionClient, status: 'CLOSED' | 'LOCKED' | 'CLOSING') {
    return tx.fiscalPeriod.create({
      data: {
        id: generateId(),
        periodStart: new Date('2027-03-01T00:00:00.000Z'),
        periodEnd: new Date('2027-03-31T00:00:00.000Z'),
        periodType: 'MONTH',
        fiscalYear: 2027,
        status,
      },
    });
  }

  const MARCH_FILE =
    'Reference,Date,Account,Debit,Credit,Bank\n' +
    `TXN-1,2027-03-05,1100,50000,,${BANK}\n` +
    'TXN-1,2027-03-05,4100,,50000,\n';

  /**
   * THE most important test on this task.
   *
   * A dry-run writes nothing, so Trigger 10 — the database's own fiscal
   * period lock — never fires during one. Without the importer's own read of
   * the period grid, a founder importing two years of history into a
   * business that has closed last quarter would get a clean dry-run and then
   * one database error naming one date, and would have to bisect their own
   * file to find the rest.
   */
  it('refuses a row dated in a CLOSED period, per row, naming the period', async () => {
    await withRollback(async (tx) => {
      const { service } = await makeService(tx);
      await createTestMoneyAccount(tx, { name: BANK });
      await closeMarch(tx, 'CLOSED');

      const plan = await service.dryRun(file('TRANSACTIONS', MARCH_FILE));

      expect(plan.blocked).toBe(true);
      // Both rows, not just the first — the point of a per-row report.
      const refusals = plan.issues.filter((i) => /already been closed/.test(i.message));
      expect(refusals.map((i) => i.rowNumber)).toEqual([2, 3]);
      // The period is NAMED, with its dates, so the user knows which one.
      expect(refusals[0]!.message).toMatch(/2027-03-01 to 2027-03-31/);
      expect(refusals[0]!.message).toMatch(/as a correction instead/);
    });
  });

  it('refuses a LOCKED period the same way, and says locked rather than closed', async () => {
    await withRollback(async (tx) => {
      const { service } = await makeService(tx);
      await createTestMoneyAccount(tx, { name: BANK });
      await closeMarch(tx, 'LOCKED');

      const plan = await service.dryRun(file('TRANSACTIONS', MARCH_FILE));
      expect(plan.blocked).toBe(true);
      expect(plan.issues[0]!.message).toMatch(/already been locked/);
    });
  });

  it('refuses a period mid-close, because only the close itself may post then', async () => {
    await withRollback(async (tx) => {
      const { service } = await makeService(tx);
      await createTestMoneyAccount(tx, { name: BANK });
      await closeMarch(tx, 'CLOSING');

      const plan = await service.dryRun(file('TRANSACTIONS', MARCH_FILE));
      expect(plan.blocked).toBe(true);
      expect(plan.issues[0]!.message).toMatch(/being closed right now/);
    });
  });

  it('COMMIT refuses it too — the same check, in the transaction that would write', async () => {
    await withRollback(async (tx) => {
      const { service, founderId } = await makeService(tx);
      await createTestMoneyAccount(tx, { name: BANK });
      await closeMarch(tx, 'CLOSED');

      // The commit does not trust the dry-run and does not skip the check.
      // It re-runs it inside its own write transaction, so the check and the
      // write see one snapshot — there is no window between them at all.
      await expect(
        service.commit({ ...file('TRANSACTIONS', MARCH_FILE), createdByFounderId: founderId }),
      ).rejects.toThrow(/cannot be imported/);
    });
  });

  it('allows a date no period covers, exactly as Trigger 10 does', async () => {
    await withRollback(async (tx) => {
      const { service, founderId } = await makeService(tx);
      await createTestMoneyAccount(tx, { name: BANK });
      // No fiscal period is created for 2027 here. Trigger 10's own comment
      // is explicit that an uncovered date is ALLOWED, and historical
      // transactions are the largest population of such dates — an importer
      // that refused them would refuse its main use.
      const result = await service.commit({
        ...file('TRANSACTIONS', MARCH_FILE),
        createdByFounderId: founderId,
      });
      await checkDeferredConstraintsNow(tx);
      expect(result.journalEntryIds).toHaveLength(1);
    });
  });
});

describe.runIf(dbAvailable)('CSV importer — the dry-run writes nothing (FR-200)', () => {
  it('runs the whole validation and leaves the books untouched', async () => {
    await withRollback(async (tx) => {
      const { service } = await makeService(tx);
      await createTestMoneyAccount(tx, { name: BANK });

      const before = await tx.journalEntry.count();
      const plan = await service.dryRun(
        file(
          'TRANSACTIONS',
          'Reference,Date,Account,Debit,Credit,Bank\n' +
            `TXN-1,2027-03-05,1100,50000,,${BANK}\n` +
            'TXN-1,2027-03-05,4100,,50000,\n',
        ),
      );

      expect(plan.blocked).toBe(false);
      expect(plan.verdict).toMatch(/Nothing has been written yet/);
      // The assertion runs in the SAME transaction the dry-run ran in, so a
      // write would be visible here. It is not a claim about rollback; it is
      // a claim that nothing was written in the first place.
      expect(await tx.journalEntry.count()).toBe(before);
      expect(await tx.account.count()).toBeGreaterThan(0);
    });
  });

  it('also writes nothing for a kind that creates rows rather than entries', async () => {
    await withRollback(async (tx) => {
      const { service } = await makeService(tx);
      const before = await tx.client.count();
      await service.dryRun(file('CLIENTS', 'Customer Name\nNusrat Rahman\n'));
      expect(await tx.client.count()).toBe(before);
    });
  });
});

describe.runIf(dbAvailable)('CSV importer — never half-commits (PRD §33)', () => {
  /**
   * A file whose EARLY rows are perfectly valid and whose later rows fail at
   * the database, past everything the importer itself can check.
   *
   * BR-19 is the vehicle: Trigger 3 refuses to let a money location go below
   * zero, and it judges the running balance as each line is inserted. The
   * importer does not simulate balances — it could not, without
   * reimplementing Balance Engine — so this file passes validation
   * completely and fails on the way in.
   *
   * That is exactly the case §33 is about: "an import that partially
   * succeeds leaves a user unable to tell what state their books are in,
   * which is worse than an import that fails."
   */
  it('rejects the whole file when a later row is refused by the database', async () => {
    await withRollback(async (tx) => {
      const { service, founderId } = await makeService(tx);
      await createTestMoneyAccount(tx, { name: BANK });

      await expect(
        service.commit({
          ...file(
            'TRANSACTIONS',
            'Reference,Date,Account,Debit,Credit,Bank\n' +
              // Valid, and would have landed on its own.
              `TXN-1,2027-03-05,1100,10000,,${BANK}\n` +
              'TXN-1,2027-03-05,4100,,10000,\n' +
              // Takes the bank to −90,000. Nothing the importer can see.
              'TXN-2,2027-03-06,6100,100000,,\n' +
              `TXN-2,2027-03-06,1100,,100000,${BANK}\n`,
          ),
          createdByFounderId: founderId,
        }),
      ).rejects.toThrow();
    });
  });

  it('never reaches the writing step at all when a row is invalid', async () => {
    await withRollback(async (tx) => {
      const { service, founderId } = await makeService(tx);
      await createTestMoneyAccount(tx, { name: BANK });
      const before = await tx.journalEntry.count();

      await expect(
        service.commit({
          ...file(
            'TRANSACTIONS',
            'Reference,Date,Account,Debit,Credit,Bank\n' +
              `TXN-1,2027-03-05,1100,10000,,${BANK}\n` +
              'TXN-1,2027-03-05,4100,,10000,\n' +
              // One bad row in an otherwise good file.
              'TXN-2,2027-03-06,9999,5000,,\n' +
              'TXN-2,2027-03-06,4100,,5000,\n',
          ),
          createdByFounderId: founderId,
        }),
      ).rejects.toThrow(/cannot be imported/);

      // The transaction is still usable, which is how we know nothing was
      // attempted rather than attempted-and-rolled-back: the good rows were
      // never written, so TXN-1 is not in the books either. There is no
      // "import the good rows" mode, deliberately — a user who imported 2 of
      // 4 rows now owns the job of finding the other 2 in a file they have
      // already half-used.
      expect(await tx.journalEntry.count()).toBe(before);
    });
  });
});
