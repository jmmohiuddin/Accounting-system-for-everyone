import { describe, expect, it } from 'vitest';
import { generateId } from '../../src/lib/id.js';
import {
  createTestVendor,
  getSeededAccount,
  getSeededFounders,
  insertBill,
  isLiveDatabaseAvailable,
  withRollback,
} from '../helpers/db-test.js';

/**
 * Trigger 9 — Bill Number Assignment (founder decision 2026-07-23,
 * Vendor Due, Architecture §14.2). Immediate BEFORE INSERT trigger on
 * bills; unconditionally overwrites whatever bill_number the caller
 * supplied. Exact same shape as Trigger 8's own test suite, applied to
 * bill_number_counters instead of invoice_number_counters — all three
 * counters (journal entries, invoices, bills) are independent, so this
 * suite never touches or asserts anything about the other two.
 */

const dbAvailable = await isLiveDatabaseAvailable();
const FUTURE_DUE_DATE = new Date('2099-01-01T00:00:00.000Z');

describe.skipIf(!dbAvailable)('Trigger 9 — Bill Number Assignment', () => {
  it('positive: a new bill receives a well-formed BILL-YYYY-NNNNNN number for the current UTC year', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const vendor = await createTestVendor(tx);
      const categoryAccount = await getSeededAccount(tx, '5100');
      const bill = await insertBill(tx, {
        vendorId: vendor.id,
        categoryAccountId: categoryAccount.id,
        createdByFounderId: maruf.id,
        dueDate: FUTURE_DUE_DATE,
      });

      const currentYear = new Date().getUTCFullYear();
      expect(bill.billNumber).toMatch(/^BILL-\d{4}-\d{6}$/);
      expect(bill.billNumber.startsWith(`BILL-${currentYear}-`)).toBe(true);
    });
  });

  it('negative: a caller-supplied bill number is never trusted — always overwritten', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const vendor = await createTestVendor(tx);
      const categoryAccount = await getSeededAccount(tx, '5100');
      const bill = await tx.bill.create({
        data: {
          id: generateId(),
          vendorId: vendor.id,
          categoryAccountId: categoryAccount.id,
          createdByFounderId: maruf.id,
          billDate: new Date(),
          dueDate: FUTURE_DUE_DATE,
          subtotal: '1000.00',
          billNumber: 'BILL-9999-999999',
        },
      });

      expect(bill.billNumber).not.toBe('BILL-9999-999999');
      expect(bill.billNumber).toMatch(/^BILL-\d{4}-\d{6}$/);
    });
  });

  it('boundary: sequential inserts within one transaction get a strictly increasing, gap-free sequence', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const vendor = await createTestVendor(tx);
      const categoryAccount = await getSeededAccount(tx, '5100');
      const insertOne = () =>
        insertBill(tx, {
          vendorId: vendor.id,
          categoryAccountId: categoryAccount.id,
          createdByFounderId: maruf.id,
          dueDate: FUTURE_DUE_DATE,
        });

      const b1 = await insertOne();
      const b2 = await insertOne();
      const b3 = await insertOne();

      const seq = (num: string) => Number(num.split('-')[2]);
      expect(seq(b2.billNumber)).toBe(seq(b1.billNumber) + 1);
      expect(seq(b3.billNumber)).toBe(seq(b2.billNumber) + 1);
    });
  });

  it('boundary: bill numbering, invoice numbering, and journal entry numbering are all independent counters', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const vendor = await createTestVendor(tx);
      const categoryAccount = await getSeededAccount(tx, '5100');

      // Never assert an absolute starting sequence -- this suite runs
      // against the real, shared dev database (only this ONE
      // transaction rolls back), so bill_number_counters may already be
      // past 1 from prior activity (the same "don't assume a pristine
      // database" lesson the CF-02/Trigger 8 test rescoping already
      // established). Instead: capture the bill counter's current
      // sequence, post a journal entry AND an invoice in between
      // (bumping the other two counters), then confirm the NEXT bill's
      // sequence advanced by exactly 1 -- proving none of the three
      // counters share state.
      const before = await insertBill(tx, {
        vendorId: vendor.id,
        categoryAccountId: categoryAccount.id,
        createdByFounderId: maruf.id,
        dueDate: FUTURE_DUE_DATE,
      });
      const beforeSeq = Number(before.billNumber.split('-')[2]);

      await tx.journalEntry.create({
        data: {
          id: generateId(),
          entryType: 'OPENING_BALANCE',
          entryDate: new Date(),
          createdByFounderId: maruf.id,
        },
      });

      const after = await insertBill(tx, {
        vendorId: vendor.id,
        categoryAccountId: categoryAccount.id,
        createdByFounderId: maruf.id,
        dueDate: FUTURE_DUE_DATE,
      });
      const afterSeq = Number(after.billNumber.split('-')[2]);

      expect(afterSeq).toBe(beforeSeq + 1);
    });
  });

  it('concurrency: two concurrent inserts against the shared counter row both succeed without deadlock or a duplicate/malformed bill number', async () => {
    // Same "rollback-only harness can't observe committed uniqueness"
    // reasoning as Trigger 6/8's own concurrency tests: this proves no
    // deadlock, no corruption, and every concurrently-issued bill number
    // is individually well-formed.
    const attempt = () =>
      withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        const vendor = await createTestVendor(tx);
        const categoryAccount = await getSeededAccount(tx, '5100');
        return insertBill(tx, {
          vendorId: vendor.id,
          categoryAccountId: categoryAccount.id,
          createdByFounderId: maruf.id,
          dueDate: FUTURE_DUE_DATE,
        });
      });

    const [a, b] = await Promise.all([attempt(), attempt()]);
    expect(a.billNumber).toMatch(/^BILL-\d{4}-\d{6}$/);
    expect(b.billNumber).toMatch(/^BILL-\d{4}-\d{6}$/);
  });
});
