import { describe, expect, it } from 'vitest';
import { Prisma } from '@prisma/client';
import { generateId } from '../../../src/lib/id.js';
import { PrismaClientRepository } from '../../../src/repositories/client-repository/client.repository.js';
import { PrismaDealRepository } from '../../../src/repositories/deal-repository/deal.repository.js';
import { PrismaInvoiceRepository } from '../../../src/repositories/invoice-repository/invoice.repository.js';
import { PrismaJournalUnitOfWork } from '../../../src/repositories/journal-unit-of-work/journal-unit-of-work.js';
import { PrismaMoneyAccountRepository } from '../../../src/repositories/money-account-repository/money-account.repository.js';
import { PrismaAccountRepository } from '../../../src/repositories/account-repository/account.repository.js';
import { PrismaReceiptUnitOfWork } from '../../../src/repositories/receipt-unit-of-work/receipt-unit-of-work.js';
import { PrismaInvoiceUnitOfWork } from '../../../src/repositories/invoice-unit-of-work/invoice-unit-of-work.js';
import { AccountResolverImpl } from '../../../src/services/account-resolver/account-resolver.service.js';
import { JournalPostingServiceImpl } from '../../../src/services/journal-posting/journal-posting.service.js';
import { ClientDueServiceImpl } from '../../../src/services/client-due-service/client-due.service.js';
import { txAsClient } from '../../helpers/tx-as-client.js';
import {
  getSeededAccount,
  getSeededFounders,
  isLiveDatabaseAvailable,
  withRollback,
} from '../../helpers/db-test.js';

const dbAvailable = await isLiveDatabaseAvailable();

/**
 * Per-line revenue accounts (Phase 3.4).
 *
 * One revenue account per INVOICE was the V1 shape. Under accrual the
 * invoice is where revenue is recognized, so a business selling two
 * different kinds of thing on one invoice could not report them separately —
 * the whole invoice landed in a single category.
 *
 * The AR debit stays ONE gross figure regardless; only the credit side
 * splits. That asymmetry is the point: the customer owes one amount, and
 * what the business earned it from is a different question.
 */
function build(tx: Prisma.TransactionClient) {
  const accounts = new PrismaAccountRepository(tx);
  return new ClientDueServiceImpl(
    new PrismaClientRepository(tx),
    new PrismaInvoiceRepository(tx),
    accounts,
    new AccountResolverImpl(accounts),
    new PrismaMoneyAccountRepository(tx),
    new JournalPostingServiceImpl(new PrismaJournalUnitOfWork(txAsClient(tx))),
    new PrismaReceiptUnitOfWork(txAsClient(tx)),
    undefined,
    new PrismaDealRepository(tx),
    new PrismaInvoiceUnitOfWork(txAsClient(tx)),
  );
}

async function clientAndDeal(tx: Prisma.TransactionClient, founderId: string, name: string) {
  const svc = build(tx);
  const client = await svc.createClient({ name });
  const deal = await new PrismaDealRepository(tx).create({
    id: generateId(),
    clientId: client.id,
    title: `${name} deal`,
    totalValue: '1000.00',
    startDate: new Date(),
    createdByFounderId: founderId,
  });
  return { svc, client, deal };
}

describe.runIf(dbAvailable)('Invoice issue — per-line revenue accounts', () => {
  it('splits the revenue credit across lines while AR stays a single gross debit', async () => {
    await withRollback(async (tx) => {
      const f = await getSeededFounders(tx);
      const { svc, client, deal } = await clientAndDeal(tx, f.all[0]!.id, 'Split Revenue Client');

      const project = await getSeededAccount(tx, '4100'); // Project Revenue
      const consulting = await getSeededAccount(tx, '4400'); // Consulting Revenue
      const ar = await getSeededAccount(tx, '1200');

      // Hand-computed: 700.00 project + 300.00 consulting = 1000.00 subtotal.
      // VAT exempt, so gross = 1000.00 and AR is debited once for all of it.
      const { created: invoice } = await svc.createInvoice({
        clientId: client.id,
        dealId: deal.id,
        revenueAccountCode: project.code, // the invoice-level default
        vatExempt: true,
        taxAmount: '0.00',
        vatExemptReason: 'Test: exempt so the arithmetic stays about the split',
        createdByFounderId: f.all[0]!.id,
        lines: [
          { description: 'Project work', amount: '700.00' },
          // This line overrides the invoice default.
          { description: 'Advisory', amount: '300.00', revenueAccountCode: consulting.code },
        ],
      });

      // `createInvoice` returns the due-aware DTO, which deliberately does
      // not carry the posting link — read the row for it.
      const row = await tx.invoice.findUniqueOrThrow({ where: { id: invoice.invoice.id } });
      expect(row.journalEntryId).toBeTruthy();
      const entry = await tx.journalEntry.findUniqueOrThrow({
        where: { id: row.journalEntryId! },
        include: { lines: true },
      });

      const sum = (accountId: string, side: 'debit' | 'credit') =>
        entry.lines
          .filter((l) => l.accountId === accountId)
          .reduce((s, l) => s.plus(l[side]), new Prisma.Decimal(0))
          .toFixed(2);

      // ONE debit to AR for the whole gross amount — the customer owes a
      // single sum, not two.
      expect(entry.lines.filter((l) => l.accountId === ar.id)).toHaveLength(1);
      expect(sum(ar.id, 'debit')).toBe('1000.00');

      // Two credits, one per category.
      expect(sum(project.id, 'credit')).toBe('700.00');
      expect(sum(consulting.id, 'credit')).toBe('300.00');

      // And it balances, which is the only thing that makes the split safe.
      const totalDebit = entry.lines.reduce((s, l) => s.plus(l.debit), new Prisma.Decimal(0));
      const totalCredit = entry.lines.reduce((s, l) => s.plus(l.credit), new Prisma.Decimal(0));
      expect(totalDebit.toFixed(2)).toBe('1000.00');
      expect(totalCredit.toFixed(2)).toBe('1000.00');
    });
  });

  it('falls back to the invoice-level account when a line names none', async () => {
    await withRollback(async (tx) => {
      const f = await getSeededFounders(tx);
      const { svc, client, deal } = await clientAndDeal(tx, f.all[0]!.id, 'Fallback Client');
      const project = await getSeededAccount(tx, '4100');

      // Every pre-existing caller sends lines with no revenueAccountCode.
      // They must keep behaving exactly as they did.
      const { created: invoice } = await svc.createInvoice({
        clientId: client.id,
        dealId: deal.id,
        revenueAccountCode: project.code,
        vatExempt: true,
        taxAmount: '0.00',
        vatExemptReason: 'Test',
        createdByFounderId: f.all[0]!.id,
        lines: [
          { description: 'Part one', amount: '250.00' },
          { description: 'Part two', amount: '150.00' },
        ],
      });

      const row = await tx.invoice.findUniqueOrThrow({ where: { id: invoice.invoice.id } });
      const entry = await tx.journalEntry.findUniqueOrThrow({
        where: { id: row.journalEntryId! },
        include: { lines: true },
      });

      // Both lines share the invoice's account, so they MERGE into one
      // credit rather than producing two identical-account lines.
      const projectLines = entry.lines.filter((l) => l.accountId === project.id);
      expect(projectLines).toHaveLength(1);
      expect(projectLines[0]!.credit.toFixed(2)).toBe('400.00');
    });
  });
});
