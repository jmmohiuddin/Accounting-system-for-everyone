import { CreditNoteKind } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { toReceiptDto } from '../api-contracts/client-due.js';
import { toCreditNoteDto } from '../api-contracts/credit-note.js';
import { toPaymentDto } from '../api-contracts/vendor-due.js';
import { clientDueService } from '../services/client-due-service/client-due.service.js';
import { vendorDueService } from '../services/vendor-due-service/vendor-due.service.js';
import {
  IsoDateString,
  MoneyString,
  PaymentDtoSchema,
  ReceiptDtoSchema,
  UuidString,
} from './shared-schemas.js';

/**
 * The endpoints the accrual conversion adds (Phase 3): credit notes, and
 * the multi-invoice / multi-bill settlement shapes the one-to-one
 * `/invoices/:id/receipts` and `/bills/:id/payments` routes cannot express.
 *
 * A separate file rather than additions to client-due.ts/vendor-due.ts
 * because these cross both registers (a payment settles bills; a receipt
 * settles invoices; neither is scoped under a single parent resource any
 * more) and because the existing two files stay exactly as they were —
 * every pre-existing endpoint keeps working unchanged, which is what makes
 * the accrual conversion a behaviour change in the LEDGER rather than a
 * breaking change at the API.
 *
 * Controller responsibilities only. Every rule — which accounts each entry
 * debits and credits, the settlement invariants, "a payment is not an
 * expense" — lives in the services.
 */

const DateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');
const DecimalString = z.string().regex(/^\d+(\.\d{1,2})?$/, 'Expected a positive decimal amount');

function toUtcDate(dateOnly: string): Date {
  return new Date(`${dateOnly}T00:00:00.000Z`);
}

const CreditNoteDtoSchema = z.object({
  id: UuidString,
  invoiceId: UuidString,
  noteDate: IsoDateString,
  amount: MoneyString,
  kind: z.nativeEnum(CreditNoteKind),
  reason: z.string(),
  journalEntryId: UuidString,
  createdByFounderId: UuidString,
  createdAt: IsoDateString,
});

const RecordCreditNoteBody = z.object({
  amount: DecimalString,
  kind: z.nativeEnum(CreditNoteKind),
  reason: z.string().min(1),
  noteDate: DateOnly.optional(),
});

const RecordAllocatedReceiptBody = z.object({
  amount: DecimalString,
  moneyAccountId: UuidString,
  receivedDate: DateOnly.optional(),
  method: z.string().optional(),
  note: z.string().optional(),
  /** At least one — this endpoint exists precisely to state the split. */
  allocations: z.array(z.object({ invoiceId: UuidString, amount: DecimalString })).min(1),
});

const RecordAllocatedPaymentBody = z.object({
  amount: DecimalString,
  moneyAccountId: UuidString,
  paidDate: DateOnly.optional(),
  allocations: z.array(z.object({ billId: UuidString, amount: DecimalString })).min(1),
});

export default async function accrualRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post(
    '/invoices/:id/credit-notes',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['client-due'],
        summary:
          'Issue a Credit Note against an Invoice — bad debt write-off, sales return, or sales ' +
          'discount. Atomically posts: debit Bad Debt Expense / Sales Returns / Sales Discounts, ' +
          'credit Accounts Receivable. No cash moves.',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        body: RecordCreditNoteBody,
        response: { 201: CreditNoteDtoSchema },
      },
    },
    async (request, reply) => {
      const creditNote = await clientDueService.recordCreditNote({
        invoiceId: request.params.id,
        amount: request.body.amount,
        kind: request.body.kind,
        reason: request.body.reason,
        noteDate: request.body.noteDate ? toUtcDate(request.body.noteDate) : undefined,
        createdByFounderId: request.user.founderId,
      });
      return reply.status(201).send(toCreditNoteDto(creditNote));
    },
  );

  r.post(
    '/receipts',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['client-due'],
        summary:
          'Record one Receipt settling SEVERAL Invoices (FR-73). Atomically posts debit money ' +
          'location / credit Accounts Receivable — never revenue, which was already recognized ' +
          'when each invoice was issued (AC-106). Allocations must sum to the receipt amount.',
        security: [{ bearerAuth: [] }],
        body: RecordAllocatedReceiptBody,
        response: { 201: ReceiptDtoSchema },
      },
    },
    async (request, reply) => {
      const receipt = await clientDueService.recordReceipt({
        // The first allocation is the receipt's anchor invoice — the
        // one-to-one `Receipt.invoiceId` column is NOT NULL and is kept
        // (schema.prisma), so a multi-invoice receipt still names one.
        invoiceId: request.body.allocations[0]!.invoiceId,
        amount: request.body.amount,
        moneyAccountId: request.body.moneyAccountId,
        receivedDate: request.body.receivedDate ? toUtcDate(request.body.receivedDate) : undefined,
        method: request.body.method,
        note: request.body.note,
        allocations: request.body.allocations,
        createdByFounderId: request.user.founderId,
      });
      return reply.status(201).send(toReceiptDto(receipt));
    },
  );

  r.post(
    '/payments',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['vendor-due'],
        summary:
          'Record one Payment settling SEVERAL Bills (FR-82). Atomically posts debit Accounts ' +
          'Payable / credit money location — never an expense, which was already recognized when ' +
          'each bill was recorded (AC-111). Allocations must sum to the payment amount.',
        security: [{ bearerAuth: [] }],
        body: RecordAllocatedPaymentBody,
        response: { 201: PaymentDtoSchema },
      },
    },
    async (request, reply) => {
      const payment = await vendorDueService.recordPayment({
        billId: request.body.allocations[0]!.billId,
        amount: request.body.amount,
        moneyAccountId: request.body.moneyAccountId,
        paidDate: request.body.paidDate ? toUtcDate(request.body.paidDate) : undefined,
        allocations: request.body.allocations,
        createdByFounderId: request.user.founderId,
      });
      return reply.status(201).send(toPaymentDto(payment));
    },
  );
}
