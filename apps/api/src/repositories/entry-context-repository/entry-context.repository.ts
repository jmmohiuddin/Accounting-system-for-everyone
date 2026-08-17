import { prisma as defaultPrisma } from '../../lib/prisma.js';
import type { QueryClient } from '../shared/query-client.js';
import type { EntryContext, EntryContextRepository, EntryOrigin } from './types.js';

/**
 * One query, one entry, everything the confirmation layer needs to talk
 * about it: the lines with their account and Money Location names, plus
 * whichever register row claims this entry as its own.
 *
 * The `include` list is wide but shallow — each branch is a unique
 * back-reference (at most one row) except `lines`, which is already the
 * hottest indexed lookup in the system (JournalLine's `@@index`
 * [journalEntryId]). Fetching them together beats six conditional
 * follow-up queries for what is, by definition, a single-entry read
 * fired once right after a posting.
 */
export class PrismaEntryContextRepository implements EntryContextRepository {
  constructor(private readonly db: QueryClient = defaultPrisma) {}

  async findByEntryId(entryId: string): Promise<EntryContext | null> {
    const entry = await this.db.journalEntry.findUnique({
      where: { id: entryId },
      include: {
        lines: {
          include: { account: true, moneyAccount: true },
          // Stable order so the "explain this" list reads the same way
          // every time it is opened. Money first is deliberate: the line
          // a founder recognises ("my bank went down") should be the one
          // they read first, not the category line.
          orderBy: [{ moneyAccountId: 'asc' }, { createdAt: 'asc' }],
        },
        receipt: { include: { invoice: { include: { client: true } } } },
        invoiceIssue: { include: { client: true } },
        payment: { include: { bill: { include: { vendor: true } } } },
        billRecord: { include: { vendor: true } },
        officeExpense: true,
        moneyDeposit: { include: { relatedFounder: true } },
      },
    });
    if (!entry) {
      return null;
    }

    const {
      lines,
      receipt,
      invoiceIssue,
      payment,
      billRecord,
      officeExpense,
      moneyDeposit,
      ...bare
    } = entry;

    return {
      entry: bare,
      lines: lines.map(({ account, moneyAccount, ...line }) => ({ line, account, moneyAccount })),
      origin: toOrigin({
        receipt,
        invoiceIssue,
        payment,
        billRecord,
        officeExpense,
        moneyDeposit,
      }),
    };
  }
}

/**
 * At most one of these is ever set — the FKs are unique in both directions
 * — so the order below is a readability choice, not a precedence rule.
 * A `null` result simply means the entry came from the generic posting
 * forms, which have no register row behind them.
 */
function toOrigin(relations: OriginRelations): EntryOrigin | null {
  const { receipt, invoiceIssue, payment, billRecord, officeExpense, moneyDeposit } = relations;

  if (receipt) {
    return {
      kind: 'RECEIPT',
      clientId: receipt.invoice.client.id,
      clientName: receipt.invoice.client.name,
      invoiceNumber: receipt.invoice.invoiceNumber,
    };
  }
  if (invoiceIssue) {
    return {
      kind: 'INVOICE_ISSUE',
      clientId: invoiceIssue.client.id,
      clientName: invoiceIssue.client.name,
      invoiceNumber: invoiceIssue.invoiceNumber,
    };
  }
  if (payment) {
    return {
      kind: 'PAYMENT',
      vendorId: payment.bill.vendor.id,
      vendorName: payment.bill.vendor.name,
      billNumber: payment.bill.billNumber,
    };
  }
  if (billRecord) {
    return {
      kind: 'BILL_RECORD',
      vendorId: billRecord.vendor.id,
      vendorName: billRecord.vendor.name,
      billNumber: billRecord.billNumber,
    };
  }
  if (officeExpense) {
    return {
      kind: 'OFFICE_EXPENSE',
      category: officeExpense.category,
      description: officeExpense.description,
    };
  }
  if (moneyDeposit) {
    return {
      kind: 'MONEY_DEPOSIT',
      reason: moneyDeposit.reason,
      founderId: moneyDeposit.relatedFounder?.id ?? null,
      founderName: moneyDeposit.relatedFounder?.name ?? null,
    };
  }
  return null;
}

/** Only the fields `toOrigin` actually reads — structural, so the Prisma
 * payload type above satisfies it without being restated in full. */
interface OriginRelations {
  receipt: { invoice: { invoiceNumber: string; client: { id: string; name: string } } } | null;
  invoiceIssue: { invoiceNumber: string; client: { id: string; name: string } } | null;
  payment: { bill: { billNumber: string; vendor: { id: string; name: string } } } | null;
  billRecord: { billNumber: string; vendor: { id: string; name: string } } | null;
  officeExpense: { category: string; description: string | null } | null;
  moneyDeposit: {
    reason: Extract<EntryOrigin, { kind: 'MONEY_DEPOSIT' }>['reason'];
    relatedFounder: { id: string; name: string } | null;
  } | null;
}

export const entryContextRepository = new PrismaEntryContextRepository();
