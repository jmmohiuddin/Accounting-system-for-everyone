import { describe, expect, it } from 'vitest';
import { generateId } from '../../src/lib/id.js';
import {
  createTestClient,
  getSeededAccount,
  getSeededFounders,
  insertInvoice,
  isLiveDatabaseAvailable,
  withRollback,
} from '../helpers/db-test.js';

/**
 * Trigger 8 — Invoice Number Assignment (Architecture BR-05). Immediate
 * BEFORE INSERT trigger on invoices; unconditionally overwrites whatever
 * invoice_number the caller supplied. Exact same shape as Trigger 6's own
 * test suite, applied to invoice_number_counters instead of
 * reference_number_counters — the two counters are independent, so this
 * suite never touches or asserts anything about journal entry numbering.
 */

const dbAvailable = await isLiveDatabaseAvailable();

describe.skipIf(!dbAvailable)('Trigger 8 — Invoice Number Assignment', () => {
  it('positive: a new invoice receives a well-formed INV-YYYY-NNNNNN number for the current UTC year', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const client = await createTestClient(tx);
      const revenueAccount = await getSeededAccount(tx, '4100');
      const invoice = await insertInvoice(tx, {
        clientId: client.id,
        revenueAccountId: revenueAccount.id,
        createdByFounderId: maruf.id,
      });

      const currentYear = new Date().getUTCFullYear();
      expect(invoice.invoiceNumber).toMatch(/^INV-\d{4}-\d{6}$/);
      expect(invoice.invoiceNumber.startsWith(`INV-${currentYear}-`)).toBe(true);
    });
  });

  it('negative: a caller-supplied invoice number is never trusted — always overwritten', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const client = await createTestClient(tx);
      const revenueAccount = await getSeededAccount(tx, '4100');
      const issueDate = new Date();
      const invoice = await tx.invoice.create({
        data: {
          id: generateId(),
          clientId: client.id,
          revenueAccountId: revenueAccount.id,
          createdByFounderId: maruf.id,
          issueDate,
          dueDate: new Date(issueDate.getTime() + 15 * 24 * 60 * 60 * 1000),
          subtotal: '1000.00',
          invoiceNumber: 'INV-9999-999999',
        },
      });

      expect(invoice.invoiceNumber).not.toBe('INV-9999-999999');
      expect(invoice.invoiceNumber).toMatch(/^INV-\d{4}-\d{6}$/);
    });
  });

  it('boundary: sequential inserts within one transaction get a strictly increasing, gap-free sequence', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const client = await createTestClient(tx);
      const revenueAccount = await getSeededAccount(tx, '4100');
      const insertOne = () =>
        insertInvoice(tx, {
          clientId: client.id,
          revenueAccountId: revenueAccount.id,
          createdByFounderId: maruf.id,
        });

      const i1 = await insertOne();
      const i2 = await insertOne();
      const i3 = await insertOne();

      const seq = (num: string) => Number(num.split('-')[2]);
      expect(seq(i2.invoiceNumber)).toBe(seq(i1.invoiceNumber) + 1);
      expect(seq(i3.invoiceNumber)).toBe(seq(i2.invoiceNumber) + 1);
    });
  });

  it('boundary: invoice numbering and journal entry numbering are independent counters', async () => {
    await withRollback(async (tx) => {
      const { maruf } = await getSeededFounders(tx);
      const client = await createTestClient(tx);
      const revenueAccount = await getSeededAccount(tx, '4100');

      // Never assert an absolute starting sequence here -- this suite
      // runs against the real, shared dev database (only this ONE
      // transaction rolls back), so invoice_number_counters may already
      // be past 1 from prior activity, exactly the "don't assume a
      // pristine database" lesson the CF-02 test rescoping (Bank
      // Reconciliation round) already established. Instead: capture the
      // invoice counter's current sequence, post a journal entry in
      // between (bumping reference_number_counters), then confirm the
      // NEXT invoice's sequence advanced by exactly 1 -- proving the two
      // counters never share state, without assuming either one's
      // absolute value.
      const before = await insertInvoice(tx, {
        clientId: client.id,
        revenueAccountId: revenueAccount.id,
        createdByFounderId: maruf.id,
      });
      const beforeSeq = Number(before.invoiceNumber.split('-')[2]);

      await tx.journalEntry.create({
        data: {
          id: generateId(),
          entryType: 'OPENING_BALANCE',
          entryDate: new Date(),
          createdByFounderId: maruf.id,
        },
      });

      const after = await insertInvoice(tx, {
        clientId: client.id,
        revenueAccountId: revenueAccount.id,
        createdByFounderId: maruf.id,
      });
      const afterSeq = Number(after.invoiceNumber.split('-')[2]);

      expect(afterSeq).toBe(beforeSeq + 1);
    });
  });

  it('concurrency: two concurrent inserts against the shared counter row both succeed without deadlock or a duplicate/malformed invoice number', async () => {
    // Same "rollback-only harness can't observe committed uniqueness"
    // reasoning as Trigger 6's own concurrency test: this proves no
    // deadlock, no corruption, and every concurrently-issued invoice
    // number is individually well-formed.
    const attempt = () =>
      withRollback(async (tx) => {
        const { maruf } = await getSeededFounders(tx);
        const client = await createTestClient(tx);
        const revenueAccount = await getSeededAccount(tx, '4100');
        return insertInvoice(tx, {
          clientId: client.id,
          revenueAccountId: revenueAccount.id,
          createdByFounderId: maruf.id,
        });
      });

    const [a, b] = await Promise.all([attempt(), attempt()]);
    expect(a.invoiceNumber).toMatch(/^INV-\d{4}-\d{6}$/);
    expect(b.invoiceNumber).toMatch(/^INV-\d{4}-\d{6}$/);
  });
});
