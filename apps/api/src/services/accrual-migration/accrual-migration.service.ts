import { Prisma, type Account, type PrismaClient } from '@prisma/client';
import { generateId } from '../../lib/id.js';
import { AppError } from '../../errors/AppError.js';
import { prisma as defaultPrisma } from '../../lib/prisma.js';
import {
  buildInvoiceIssueLines,
  buildReceiptSettlementLines,
} from '../client-due-service/accrual-posting.js';
import { journalPostingService } from '../journal-posting/journal-posting.service.js';
import type { JournalEntryWithLines, JournalPostingService } from '../journal-posting/types.js';
import {
  buildBillRecordLines,
  buildPaymentSettlementLines,
} from '../vendor-due-service/accrual-posting.js';
import {
  ACCRUAL_MIGRATION_SOURCE_TYPE,
  readAccountTypes,
  readCashBasisSnapshot,
  readTrialBalance,
  runArApGate,
  runCashBasisGate,
  runTrialBalanceGate,
} from './gates.js';
import {
  runAccrualMigrationTransaction,
  type AccrualMigrationWriteContext,
} from './migration-unit-of-work.js';
import { buildInvoiceRevenueSources } from './plan.js';
import type { BackfillCounts, BackfillReport, PostingSummary } from './types.js';

/**
 * THE HISTORICAL BACKFILL (Document 3 §14.3, roadmap phases 3.5/3.6).
 *
 * The accrual posting rules shipped first, and on any database with
 * existing history that left the product broken: `recordReceipt` now
 * REJECTS a receipt against an invoice whose `journalEntryId` is null,
 * because crediting Accounts Receivable that was never debited would drive
 * it negative. Every invoice and bill that predates the conversion has a
 * null `journalEntryId`. This is what fixes that, once, per deployment.
 *
 * What it does, exactly:
 *
 *   EVERY UNPOSTED INVOICE  gets a new entry DATED TO ITS ISSUE DATE:
 *                           debit Accounts Receivable, credit revenue.
 *   EVERY UNPOSTED BILL     gets one DATED TO ITS BILL DATE:
 *                           debit the expense category, credit Accounts
 *                           Payable.
 *   EVERY OLD SETTLEMENT    gets a REVERSAL and a REPLACEMENT, both DATED
 *                           TO THE ORIGINAL'S entryDate: cash/AR for a
 *                           receipt, AP/cash for a payment.
 *
 * ── The rule this exists to not break ───────────────────────────────────
 *
 * NO POSTED ROW IS EVER MUTATED — NOT EVEN BY A MIGRATION. Conflict C-12
 * settled this explicitly. An earlier draft re-pointed the existing
 * entries directly, which would have needed the immutability trigger
 * disabled, contradicting AC-063, INV-06, ER-04, FR-42, principle P6,
 * GAC-04 and trigger T-03 at once — immediately after Phase 0 was spent
 * establishing that those triggers are deployed. So: no
 * `session_replication_role = replica`, and no UPDATE or DELETE against
 * journal_entries or journal_lines anywhere in this module or the unit of
 * work it runs on.
 *
 * The price is a visible reversal-and-repost pair against every historical
 * settlement. That is the correct outcome and not a regrettable one: it is
 * an honest record that the basis of the books changed on a particular
 * date, which is exactly what an accountant reviewing the conversion needs
 * to see. A silently re-pointed entry would leave no such trace.
 *
 * `Invoice.journalEntryId` and `Bill.journalEntryId` ARE written. Those are
 * subledger columns, not posted ledger rows, and both were declared
 * nullable for precisely this.
 *
 * ── Ordering, which is load-bearing ─────────────────────────────────────
 *
 * Within each reversal/replacement pair the CASH-INCREASING entry is posted
 * first. Trigger 3 (Two-Check Rule, BR-19) is a plain per-row AFTER INSERT
 * check — not deferred — and it rejects any line that leaves a money
 * location negative. Reversing a receipt CREDITS cash; on a money location
 * whose balance has since been spent down, doing that before posting the
 * replacement debit would take it below zero and the trigger would
 * (correctly) refuse. Posting the increase first means the balance never
 * dips below where it started, whatever the account's history. Both
 * entries land in the same transaction, so which one was inserted first
 * has no accounting meaning — only this one.
 */

export interface AccrualBackfillOptions {
  /** Default FALSE. `--dry-run` is the default mode of the CLI, and this
   * default is where that actually lives. */
  commit?: boolean;
  /** Progress reporting for the CLI's numbered steps. */
  onStep?: (message: string) => void;
  timeoutMs?: number;
}

export interface AccrualMigrationService {
  runBackfill(options?: AccrualBackfillOptions): Promise<BackfillReport>;
}

/** A settlement whose entry is still in the old cash-basis shape, with
 * everything the pair needs already resolved. */
interface SettlementToConvert {
  /** Receipt or Payment id — only for error messages. */
  id: string;
  subject: string;
  amount: Prisma.Decimal;
  moneyAccountId: string;
  /** The GL account the ORIGINAL posting used for this money location.
   * Taken from the original entry rather than re-resolved by role, so the
   * reversal (which reproduces the original's own lines) and the
   * replacement cancel each other exactly, even if the money location's
   * type has been changed since. No account code is spelled anywhere —
   * R-11 is intact. */
  moneyGLAccountId: string;
  createdByFounderId: string;
  original: { id: string; entryDate: Date; referenceNumber: string };
}

function emptyCounts(): BackfillCounts {
  return {
    invoicesScanned: 0,
    invoicesConverted: 0,
    invoicesAlreadyPosted: 0,
    billsScanned: 0,
    billsConverted: 0,
    billsAlreadyPosted: 0,
    receiptsScanned: 0,
    receiptsConverted: 0,
    receiptsAlreadyAccrual: 0,
    receiptsSkippedAlreadyReversed: 0,
    paymentsScanned: 0,
    paymentsConverted: 0,
    paymentsAlreadyAccrual: 0,
    paymentsSkippedAlreadyReversed: 0,
    entriesPosted: 0,
  };
}

export class AccrualMigrationServiceImpl implements AccrualMigrationService {
  constructor(
    private readonly db: PrismaClient = defaultPrisma,
    /** A1: the only thing in this codebase that writes to the ledger. A
     * migration is not an exception to that either. */
    private readonly journalPosting: JournalPostingService = journalPostingService,
  ) {}

  async runBackfill(options: AccrualBackfillOptions = {}): Promise<BackfillReport> {
    const commit = options.commit ?? false;
    const step = options.onStep ?? (() => {});
    const batchId = generateId();

    return runAccrualMigrationTransaction(
      this.db,
      async (ctx) => this.runWithinTransaction(ctx, batchId, commit, step),
      {
        commit,
        // Document 3 §14.3: all three gates must pass or the whole
        // migration rolls back.
        commitIf: (report) => report.status === 'PASS',
        timeoutMs: options.timeoutMs,
      },
    );
  }

  private async runWithinTransaction(
    ctx: AccrualMigrationWriteContext,
    batchId: string,
    commit: boolean,
    step: (message: string) => void,
  ): Promise<BackfillReport> {
    const counts = emptyCounts();
    const postings: PostingSummary[] = [];

    // Both by ROLE, never by code (R-11/TR-COA-01). Structural for this
    // whole operation — an unbound role fails loudly here, before anything
    // is posted, rather than halfway through the book.
    const receivable = await ctx.accountResolver.resolve('ACCOUNTS_RECEIVABLE');
    const payable = await ctx.accountResolver.resolve('ACCOUNTS_PAYABLE');

    step('Reading the chart of accounts and the pre-migration trial balance');
    const accountTypeById = await readAccountTypes(ctx.tx);
    const trialBefore = await readTrialBalance(ctx.tx);

    step('Reading the pre-migration cash-basis figures for every historical period');
    const cashBefore = await readCashBasisSnapshot(ctx.tx, accountTypeById);

    step('Scanning invoices, bills, receipts and payments for rows that predate the conversion');
    const invoices = await this.scanInvoices(ctx, counts);
    const bills = await this.scanBills(ctx, counts);
    const receipts = await this.scanReceipts(ctx, counts, receivable);
    const payments = await this.scanPayments(ctx, counts, payable);

    step(
      `Posting the conversion (batch ${batchId}): ${invoices.length} invoice(s), ` +
        `${bills.length} bill(s), ${receipts.length} receipt(s), ${payments.length} payment(s)`,
    );
    await this.postInvoices(ctx, batchId, invoices, receivable, counts, postings);
    await this.postBills(ctx, batchId, bills, payable, counts, postings);
    await this.postReceiptPairs(ctx, batchId, receipts, receivable, counts, postings);
    await this.postPaymentPairs(ctx, batchId, payments, payable, counts, postings);

    // Triggers 1 and 4 are DEFERRABLE INITIALLY DEFERRED and would
    // otherwise only judge this work at COMMIT — where Prisma does not
    // throw (see repositories/shared/serializable-write.ts). Forcing them
    // here means the gates below grade a state the database has already
    // accepted.
    await ctx.flushDeferredConstraints();

    step('Gate 1 of 3 — the trial balance still balances');
    const trialAfter = await readTrialBalance(ctx.tx);
    const gate1 = runTrialBalanceGate(trialBefore, trialAfter);

    step('Gate 2 of 3 — cash-basis revenue and expense per period are unchanged');
    const cashAfter = await readCashBasisSnapshot(ctx.tx, accountTypeById);
    const gate2 = runCashBasisGate(cashBefore, cashAfter);

    step('Gate 3 of 3 — Accounts Receivable and Payable agree with the due calculation');
    const gate3 = await runArApGate(ctx.tx, receivable.id, payable.id);

    const gates = [gate1, gate2, gate3];
    const status = gates.every((gate) => gate.status === 'PASS') ? 'PASS' : 'FAIL';

    return {
      batchId,
      // Never asserted optimistically: a dry run never commits, and a FAIL
      // is rolled back by the unit of work's `commitIf` veto.
      committed: commit && status === 'PASS',
      counts,
      postings,
      gates,
      status,
    };
  }

  // ── Scanning ───────────────────────────────────────────────────────────

  /** Idempotency, receivables side: an invoice that already has a
   * `journalEntryId` was either issued after the conversion or backfilled
   * by an earlier run, and is skipped. Running this twice therefore posts
   * nothing the second time. */
  private async scanInvoices(ctx: AccrualMigrationWriteContext, counts: BackfillCounts) {
    counts.invoicesScanned = await ctx.tx.invoice.count();
    const unposted = await ctx.tx.invoice.findMany({
      where: { journalEntryId: null },
      include: { lines: true, client: { select: { name: true } } },
      // Oldest first, so the reference numbers Trigger 6 assigns run in the
      // same order as the history being converted.
      orderBy: [{ issueDate: 'asc' }, { createdAt: 'asc' }],
    });
    counts.invoicesAlreadyPosted = counts.invoicesScanned - unposted.length;
    return unposted;
  }

  private async scanBills(ctx: AccrualMigrationWriteContext, counts: BackfillCounts) {
    counts.billsScanned = await ctx.tx.bill.count();
    const unposted = await ctx.tx.bill.findMany({
      where: { journalEntryId: null },
      include: { vendor: { select: { name: true } } },
      orderBy: [{ billDate: 'asc' }, { createdAt: 'asc' }],
    });
    counts.billsAlreadyPosted = counts.billsScanned - unposted.length;
    return unposted;
  }

  /**
   * Idempotency, settlements side, and it needs two tests rather than one
   * because a settlement's own entry is IMMUTABLE — a converted receipt
   * still has its original cash-basis entry sitting in the ledger forever,
   * so "does this entry credit revenue?" alone would re-convert it on every
   * run.
   *
   *   1. AN ENTRY THAT ALREADY TOUCHES ACCOUNTS RECEIVABLE is in the new
   *      shape and has nothing to convert.
   *   2. AN ENTRY THAT HAS ALREADY BEEN REVERSED is left alone.
   *      `JournalEntry.reversalOfEntryId` is UNIQUE, so an entry can be
   *      reversed at most once — the database itself would reject a second
   *      attempt. This is what makes a second run a no-op, and it also
   *      correctly steps around a receipt whose entry was reversed by
   *      something else entirely (a reconciliation correction). Such a
   *      receipt is reported, not silently ignored, and if leaving it alone
   *      does put AR out of step with the subledger, Gate 3 fails the whole
   *      migration rather than committing a book that does not add up.
   */
  private async scanReceipts(
    ctx: AccrualMigrationWriteContext,
    counts: BackfillCounts,
    receivable: Account,
  ): Promise<SettlementToConvert[]> {
    const receipts = await ctx.tx.receipt.findMany({
      include: {
        invoice: { select: { invoiceNumber: true } },
        journalEntry: { include: { lines: true } },
      },
      orderBy: [{ receivedDate: 'asc' }, { createdAt: 'asc' }],
    });
    counts.receiptsScanned = receipts.length;

    const reversed = await this.alreadyReversedEntryIds(
      ctx,
      receipts.map((receipt) => receipt.journalEntryId),
    );

    const toConvert: SettlementToConvert[] = [];
    for (const receipt of receipts) {
      const entry = receipt.journalEntry;
      if (entry.lines.some((line) => line.accountId === receivable.id)) {
        counts.receiptsAlreadyAccrual += 1;
        continue;
      }
      if (reversed.has(entry.id)) {
        counts.receiptsSkippedAlreadyReversed += 1;
        continue;
      }
      toConvert.push({
        id: receipt.id,
        subject: receipt.invoice.invoiceNumber,
        amount: receipt.amount,
        moneyAccountId: receipt.moneyAccountId,
        moneyGLAccountId: this.moneyGLAccountOf(entry, 'receipt', receipt.id),
        createdByFounderId: receipt.createdByFounderId,
        original: {
          id: entry.id,
          entryDate: entry.entryDate,
          referenceNumber: entry.referenceNumber,
        },
      });
    }
    return toConvert;
  }

  private async scanPayments(
    ctx: AccrualMigrationWriteContext,
    counts: BackfillCounts,
    payable: Account,
  ): Promise<SettlementToConvert[]> {
    const payments = await ctx.tx.payment.findMany({
      include: {
        bill: { select: { billNumber: true } },
        journalEntry: { include: { lines: true } },
      },
      orderBy: [{ paidDate: 'asc' }, { createdAt: 'asc' }],
    });
    counts.paymentsScanned = payments.length;

    const reversed = await this.alreadyReversedEntryIds(
      ctx,
      payments.map((payment) => payment.journalEntryId),
    );

    const toConvert: SettlementToConvert[] = [];
    for (const payment of payments) {
      const entry = payment.journalEntry;
      if (entry.lines.some((line) => line.accountId === payable.id)) {
        counts.paymentsAlreadyAccrual += 1;
        continue;
      }
      if (reversed.has(entry.id)) {
        counts.paymentsSkippedAlreadyReversed += 1;
        continue;
      }
      toConvert.push({
        id: payment.id,
        subject: payment.bill.billNumber,
        amount: payment.amount,
        moneyAccountId: payment.moneyAccountId,
        moneyGLAccountId: this.moneyGLAccountOf(entry, 'payment', payment.id),
        createdByFounderId: payment.createdByFounderId,
        original: {
          id: entry.id,
          entryDate: entry.entryDate,
          referenceNumber: entry.referenceNumber,
        },
      });
    }
    return toConvert;
  }

  private async alreadyReversedEntryIds(
    ctx: AccrualMigrationWriteContext,
    entryIds: string[],
  ): Promise<Set<string>> {
    if (entryIds.length === 0) return new Set();
    const reversals = await ctx.tx.journalEntry.findMany({
      where: { reversalOfEntryId: { in: entryIds } },
      select: { reversalOfEntryId: true },
    });
    return new Set(
      reversals.flatMap((row) => (row.reversalOfEntryId ? [row.reversalOfEntryId] : [])),
    );
  }

  /** Every settlement posting has exactly one line carrying a
   * `moneyAccountId` — that is what a settlement IS. A row that does not
   * stops the whole migration rather than being guessed at: the alternative
   * is posting a replacement against the wrong GL account and discovering
   * it at Gate 3 as an unexplained difference. */
  private moneyGLAccountOf(
    entry: JournalEntryWithLines,
    kind: 'receipt' | 'payment',
    rowId: string,
  ): string {
    const moneyLine = entry.lines.find((line) => line.moneyAccountId !== null);
    if (!moneyLine) {
      throw new AppError({
        message:
          `The ${kind} ${rowId} points at record ${entry.referenceNumber}, which does not touch ` +
          'anywhere you keep money. It therefore cannot be the settlement it claims to be, so ' +
          'the changeover has stopped rather than guess. Nothing has changed. Please have this ' +
          'record looked at before converting again.',
        statusCode: 500,
        code: 'ACCRUAL_MIGRATION_MALFORMED_SETTLEMENT',
        details: { kind, rowId, journalEntryId: entry.id },
      });
    }
    return moneyLine.accountId;
  }

  // ── Posting ────────────────────────────────────────────────────────────

  private async postInvoices(
    ctx: AccrualMigrationWriteContext,
    batchId: string,
    invoices: Awaited<ReturnType<AccrualMigrationServiceImpl['scanInvoices']>>,
    receivable: Account,
    counts: BackfillCounts,
    postings: PostingSummary[],
  ): Promise<void> {
    // Resolved once, and only when some invoice in the batch actually
    // carries VAT — a business that charges none never depends on the role
    // being bound, exactly as at the live issue path.
    let taxPayable: Account | null = null;
    if (invoices.some((invoice) => invoice.vatAmount.greaterThan(0))) {
      taxPayable = await ctx.accountResolver.resolve('TAX_PAYABLE');
    }

    for (const invoice of invoices) {
      const entry = await this.journalPosting.postWithinTransaction(ctx, {
        entryType: 'REVENUE',
        // DATED TO THE ISSUE DATE, never to today. The whole point of the
        // backfill is that the revenue was earned when the invoice was
        // issued.
        entryDate: invoice.issueDate,
        createdByFounderId: invoice.createdByFounderId,
        reason:
          `Accrual migration: invoice ${invoice.invoiceNumber} issued to ${invoice.client.name} ` +
          '(backfilled — this invoice predates the accrual conversion)',
        sourceType: ACCRUAL_MIGRATION_SOURCE_TYPE,
        sourceId: batchId,
        lines: buildInvoiceIssueLines(
          buildInvoiceRevenueSources(invoice, invoice.lines),
          invoice.vatAmount,
          { receivableAccountId: receivable.id, taxPayableAccountId: taxPayable?.id ?? null },
        ),
      });

      // A subledger column, not a posted ledger row — the one write in this
      // whole module that touches an existing row, and the reason
      // `Invoice.journalEntryId` was declared nullable.
      await ctx.linkInvoiceToEntry(invoice.id, entry.id);

      counts.invoicesConverted += 1;
      counts.entriesPosted += 1;
      postings.push(
        summarize(
          'INVOICE_ISSUE',
          invoice.invoiceNumber,
          entry,
          invoice.subtotal.plus(invoice.vatAmount),
        ),
      );
    }
  }

  private async postBills(
    ctx: AccrualMigrationWriteContext,
    batchId: string,
    bills: Awaited<ReturnType<AccrualMigrationServiceImpl['scanBills']>>,
    payable: Account,
    counts: BackfillCounts,
    postings: PostingSummary[],
  ): Promise<void> {
    for (const bill of bills) {
      const entry = await this.journalPosting.postWithinTransaction(ctx, {
        entryType: 'EXPENSE',
        entryDate: bill.billDate,
        createdByFounderId: bill.createdByFounderId,
        reason:
          `Accrual migration: bill ${bill.billNumber} recorded from ${bill.vendor.name} ` +
          '(backfilled — this bill predates the accrual conversion)',
        sourceType: ACCRUAL_MIGRATION_SOURCE_TYPE,
        sourceId: batchId,
        lines: buildBillRecordLines(bill.subtotal, bill.categoryAccountId, payable.id),
      });

      await ctx.linkBillToEntry(bill.id, entry.id);

      counts.billsConverted += 1;
      counts.entriesPosted += 1;
      postings.push(summarize('BILL_RECORD', bill.billNumber, entry, bill.subtotal));
    }
  }

  /** Replacement first, then reversal — the cash-increasing entry of the
   * pair leads. See this file's header for why that is not arbitrary. */
  private async postReceiptPairs(
    ctx: AccrualMigrationWriteContext,
    batchId: string,
    receipts: SettlementToConvert[],
    receivable: Account,
    counts: BackfillCounts,
    postings: PostingSummary[],
  ): Promise<void> {
    for (const receipt of receipts) {
      const replacement = await this.journalPosting.postWithinTransaction(ctx, {
        // Not REVENUE: the revenue is now recognized by the invoice's own
        // issue entry, and recognizing it again here would be the very
        // double-count this conversion exists to end (AC-106).
        entryType: 'TRANSFER',
        entryDate: receipt.original.entryDate,
        createdByFounderId: receipt.createdByFounderId,
        reason:
          `Accrual migration: client payment on invoice ${receipt.subject} re-posted against ` +
          `Accounts Receivable (replaces cash-basis entry ${receipt.original.referenceNumber})`,
        sourceType: ACCRUAL_MIGRATION_SOURCE_TYPE,
        sourceId: batchId,
        lines: buildReceiptSettlementLines(
          receipt.amount,
          receipt.moneyGLAccountId,
          receipt.moneyAccountId,
          receivable.id,
        ),
      });

      const { reversalOfOriginal } = await this.journalPosting.reverseWithinTransaction(ctx, {
        originalEntryId: receipt.original.id,
        createdByFounderId: receipt.createdByFounderId,
        entryDate: receipt.original.entryDate,
        reason:
          `Accrual migration: reversing cash-basis receipt posting ` +
          `${receipt.original.referenceNumber} — revenue is now recognized at invoice issue`,
        sourceType: ACCRUAL_MIGRATION_SOURCE_TYPE,
        sourceId: batchId,
      });

      counts.receiptsConverted += 1;
      counts.entriesPosted += 2;
      postings.push(
        summarize('RECEIPT_REPLACEMENT', receipt.subject, replacement, receipt.amount),
        summarize('RECEIPT_REVERSAL', receipt.subject, reversalOfOriginal, receipt.amount),
      );
    }
  }

  /** Reversal first here, replacement second — and for the same reason,
   * mirrored: reversing a payment DEBITS cash, so the increase again
   * leads. */
  private async postPaymentPairs(
    ctx: AccrualMigrationWriteContext,
    batchId: string,
    payments: SettlementToConvert[],
    payable: Account,
    counts: BackfillCounts,
    postings: PostingSummary[],
  ): Promise<void> {
    for (const payment of payments) {
      const { reversalOfOriginal } = await this.journalPosting.reverseWithinTransaction(ctx, {
        originalEntryId: payment.original.id,
        createdByFounderId: payment.createdByFounderId,
        entryDate: payment.original.entryDate,
        reason:
          `Accrual migration: reversing cash-basis payment posting ` +
          `${payment.original.referenceNumber} — the expense is now recognized when the bill was recorded`,
        sourceType: ACCRUAL_MIGRATION_SOURCE_TYPE,
        sourceId: batchId,
      });

      const replacement = await this.journalPosting.postWithinTransaction(ctx, {
        entryType: 'TRANSFER',
        entryDate: payment.original.entryDate,
        createdByFounderId: payment.createdByFounderId,
        reason:
          `Accrual migration: vendor payment on bill ${payment.subject} re-posted against ` +
          `Accounts Payable (replaces cash-basis entry ${payment.original.referenceNumber})`,
        sourceType: ACCRUAL_MIGRATION_SOURCE_TYPE,
        sourceId: batchId,
        lines: buildPaymentSettlementLines(
          payment.amount,
          payable.id,
          payment.moneyGLAccountId,
          payment.moneyAccountId,
        ),
      });

      counts.paymentsConverted += 1;
      counts.entriesPosted += 2;
      postings.push(
        summarize('PAYMENT_REVERSAL', payment.subject, reversalOfOriginal, payment.amount),
        summarize('PAYMENT_REPLACEMENT', payment.subject, replacement, payment.amount),
      );
    }
  }
}

function summarize(
  kind: PostingSummary['kind'],
  subject: string,
  entry: JournalEntryWithLines,
  amount: Prisma.Decimal,
): PostingSummary {
  return {
    kind,
    subject,
    entryDate: entry.entryDate.toISOString().slice(0, 10),
    referenceNumber: entry.referenceNumber,
    amount: amount.toFixed(2),
  };
}

export const accrualMigrationService = new AccrualMigrationServiceImpl();
