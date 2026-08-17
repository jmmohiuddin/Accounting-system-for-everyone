import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  toClientActivityItemDto,
  toClientDto,
  toClientDueReportDto,
  toInvoiceDto,
  toInvoiceWithDetailsDto,
  toReceiptDto,
} from '../api-contracts/client-due.js';
import { clientDueService } from '../services/client-due-service/client-due.service.js';
import { computeSubtotal } from '../services/client-due-service/due-calculation.js';
import { activeTaxModule } from '../services/tax-service/tax-service.js';
import {
  ClientActivityItemDtoSchema,
  ClientDtoSchema,
  ClientDueReportDtoSchema,
  InvoiceDtoSchema,
  CreateInvoiceResultDtoSchema,
  InvoiceWithDetailsDtoSchema,
  ReceiptDtoSchema,
  UuidString,
} from './shared-schemas.js';

/**
 * Client Due endpoints (Architecture §14.1, founder decisions
 * 2026-07-23). Controller responsibilities only — every RULE (VAT
 * computation, invoice numbering, due/aging/overdue, the atomic
 * receipt-plus-journal write) lives in ClientDueService.
 */

const DateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');
const DecimalString = z.string().regex(/^\d+(\.\d{1,2})?$/, 'Expected a positive decimal amount');

function toUtcDate(dateOnly: string): Date {
  return new Date(`${dateOnly}T00:00:00.000Z`);
}

const CreateClientBody = z.object({
  name: z.string().min(1),
  contactInfo: z.string().optional(),
  companyName: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().optional(),
  address: z.string().optional(),
  logoUrl: z.string().optional(),
  notes: z.string().optional(),
  // FR-70. `paymentTermDays` bounded exactly as the CHECK constraint is
  // (0 is "due on receipt"; the ceiling catches a typo becoming a document
  // that is never due). `creditLimit` is NULLABLE ON PURPOSE — sending
  // `null` clears an agreed limit, which is different from omitting the
  // field (leave it alone) and different again from `"0.00"` (cash only).
  paymentTermDays: z.number().int().min(0).max(36500).optional(),
  creditLimit: z
    .string()
    .regex(/^\d+(\.\d{1,2})?$/, 'Expected a non-negative decimal amount')
    .nullable()
    .optional(),
});

const UpdateClientBody = z.object({
  name: z.string().min(1).optional(),
  contactInfo: z.string().optional(),
  companyName: z.string().optional(),
  phone: z.string().optional(),
  email: z.string().optional(),
  address: z.string().optional(),
  logoUrl: z.string().optional(),
  notes: z.string().optional(),
  // FR-70. `paymentTermDays` bounded exactly as the CHECK constraint is
  // (0 is "due on receipt"; the ceiling catches a typo becoming a document
  // that is never due). `creditLimit` is NULLABLE ON PURPOSE — sending
  // `null` clears an agreed limit, which is different from omitting the
  // field (leave it alone) and different again from `"0.00"` (cash only).
  paymentTermDays: z.number().int().min(0).max(36500).optional(),
  creditLimit: z
    .string()
    .regex(/^\d+(\.\d{1,2})?$/, 'Expected a non-negative decimal amount')
    .nullable()
    .optional(),
});

const CreateInvoiceBody = z.object({
  clientId: UuidString,
  dealId: UuidString,
  revenueAccountCode: z.string().min(1),
  issueDate: DateOnly.optional(),
  vatExempt: z.boolean(),
  vatExemptReason: z.string().optional(),
  lines: z
    .array(
      z.object({
        description: z.string().min(1),
        quantity: DecimalString.optional(),
        unitPrice: DecimalString.optional(),
        amount: DecimalString,
        /// Per-line revenue account (Phase 3.4). Omit and the line falls
        /// back to the invoice-level `revenueAccountCode` above, which is
        /// what every pre-existing caller does and what keeps one revenue
        /// account per invoice working unchanged. Set it to split ONE
        /// invoice across several revenue categories — the invoice's AR
        /// debit stays a single gross figure either way; only the credit
        /// side splits.
        revenueAccountCode: z.string().min(1).optional(),
      }),
    )
    .min(1),
});

const RecordReceiptBody = z.object({
  amount: DecimalString,
  moneyAccountId: UuidString,
  receivedDate: DateOnly.optional(),
  method: z.string().optional(),
  note: z.string().optional(),
});

export default async function clientDueRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post(
    '/clients',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['client-due'],
        summary: 'Create a Client',
        security: [{ bearerAuth: [] }],
        body: CreateClientBody,
        response: { 201: ClientDtoSchema },
      },
    },
    async (request, reply) => {
      const client = await clientDueService.createClient(request.body);
      return reply.status(201).send(toClientDto(client));
    },
  );

  r.get(
    '/clients',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['client-due'],
        summary: 'List every Client',
        security: [{ bearerAuth: [] }],
        querystring: z.object({ includeArchived: z.coerce.boolean().optional() }),
        response: { 200: z.array(ClientDtoSchema) },
      },
    },
    async (request) => {
      const clients = await clientDueService.listClients(request.query.includeArchived);
      return clients.map(toClientDto);
    },
  );

  r.get(
    '/clients/search',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['client-due'],
        summary:
          'Search Clients by id/name/companyName/phone/email (founder decision 2026-08-09 — not a general search endpoint)',
        security: [{ bearerAuth: [] }],
        querystring: z.object({ q: z.string().min(1) }),
        response: { 200: z.array(ClientDtoSchema) },
      },
    },
    async (request) => {
      const clients = await clientDueService.searchClients(request.query.q);
      return clients.map(toClientDto);
    },
  );

  r.get(
    '/clients/:id/activity',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['client-due'],
        summary:
          'Live-derived Client History (founder decision 2026-08-09) — never a second Timeline',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 200: z.array(ClientActivityItemDtoSchema) },
      },
    },
    async (request) => {
      const items = await clientDueService.getClientActivity(request.params.id);
      return items.map(toClientActivityItemDto);
    },
  );

  r.get(
    '/clients/:id',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['client-due'],
        summary: 'Get one Client',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 200: ClientDtoSchema },
      },
    },
    async (request) => {
      const client = await clientDueService.getClient(request.params.id);
      return toClientDto(client);
    },
  );

  r.patch(
    '/clients/:id',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['client-due'],
        summary: "Update a Client's name/contact info",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        body: UpdateClientBody,
        response: { 200: ClientDtoSchema },
      },
    },
    async (request) => {
      const client = await clientDueService.updateClient(request.params.id, request.body);
      return toClientDto(client);
    },
  );

  r.post(
    '/clients/:id/archive',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['client-due'],
        summary: 'Archive a Client (DL-01 soft-delete)',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 204: z.void() },
      },
    },
    async (request, reply) => {
      await clientDueService.archiveClient(request.params.id);
      return reply.status(204).send();
    },
  );

  r.post(
    '/invoices',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['client-due'],
        summary: 'Create an Invoice (BR-05 numbering, BR-10 due date, BR-15 VAT)',
        security: [{ bearerAuth: [] }],
        body: CreateInvoiceBody,
        response: { 201: CreateInvoiceResultDtoSchema },
      },
    },
    async (request, reply) => {
      const issueDate = request.body.issueDate ? toUtcDate(request.body.issueDate) : new Date();

      // ── FR-210/FR-211/FR-213: WHERE THE TAX MODULE MEETS THE CORE ─────
      //
      // The only place in the API that asks a jurisdiction anything. The
      // module computes the tax; `createInvoice` is handed the amount and
      // stores it. Putting the join HERE rather than inside
      // `ClientDueService` is what makes the accounting core genuinely
      // jurisdiction-neutral: it imports neither the tax module nor its
      // interface, so there is nothing in it to change when the
      // jurisdiction does.
      //
      // The subtotal comes from `computeSubtotal` — the SAME helper the
      // service uses, not a second derivation. Two derivations that drifted
      // would post a tax that did not match the invoice's own subtotal, so
      // there is one function and both callers use it.
      //
      // The HTTP contract is unchanged: the client still sends `vatExempt`
      // and lines, never an amount, so a caller cannot dictate its own tax.
      const taxComputation = activeTaxModule().computeSalesTax({
        taxableAmount: computeSubtotal(request.body.lines),
        exempt: request.body.vatExempt,
        exemptReason: request.body.vatExemptReason,
        // The rate in force ON THE DAY OF SUPPLY, never today's — a
        // back-dated invoice must carry the rate that applied then.
        onDate: issueDate,
      });

      const result = await clientDueService.createInvoice({
        clientId: request.body.clientId,
        dealId: request.body.dealId,
        revenueAccountCode: request.body.revenueAccountCode,
        issueDate,
        vatExempt: request.body.vatExempt,
        vatExemptReason: request.body.vatExemptReason,
        taxAmount: taxComputation.amount.toFixed(2),
        lines: request.body.lines,
        createdByFounderId: request.user.founderId,
      });
      // The envelope, not the invoice — see CreateInvoiceResultDtoSchema.
      // `warnings` always ships, empty when there is nothing to say.
      return reply.status(201).send({
        invoice: toInvoiceWithDetailsDto(result.created),
        warnings: result.warnings,
      });
    },
  );

  r.get(
    '/invoices',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['client-due'],
        summary: 'List invoices, each with its live-computed due/aging/overdue status',
        security: [{ bearerAuth: [] }],
        querystring: z.object({
          clientId: UuidString.optional(),
          dealId: UuidString.optional(),
          includeArchived: z.coerce.boolean().optional(),
        }),
        response: { 200: z.array(InvoiceDtoSchema) },
      },
    },
    async (request) => {
      const dues = await clientDueService.listInvoices(request.query);
      return dues.map(toInvoiceDto);
    },
  );

  r.get(
    '/invoices/:id',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['client-due'],
        summary: 'Get one Invoice with its lines and receipts',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 200: InvoiceWithDetailsDtoSchema },
      },
    },
    async (request) => {
      const invoice = await clientDueService.getInvoice(request.params.id);
      return toInvoiceWithDetailsDto(invoice);
    },
  );

  r.post(
    '/invoices/:id/archive',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['client-due'],
        summary: 'Archive an Invoice (DL-01 soft-delete)',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 204: z.void() },
      },
    },
    async (request, reply) => {
      await clientDueService.archiveInvoice(request.params.id);
      return reply.status(204).send();
    },
  );

  r.post(
    '/invoices/:id/receipts',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['client-due'],
        summary: 'Record a Receipt — atomically posts its journal entry too',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        body: RecordReceiptBody,
        response: { 201: ReceiptDtoSchema },
      },
    },
    async (request, reply) => {
      const receipt = await clientDueService.recordReceipt({
        invoiceId: request.params.id,
        amount: request.body.amount,
        moneyAccountId: request.body.moneyAccountId,
        receivedDate: request.body.receivedDate ? toUtcDate(request.body.receivedDate) : undefined,
        method: request.body.method,
        note: request.body.note,
        createdByFounderId: request.user.founderId,
      });
      return reply.status(201).send(toReceiptDto(receipt));
    },
  );

  r.get(
    '/client-due',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['client-due'],
        summary:
          'Company-wide Client Due report — per client, aging buckets, overdue total. ' +
          'Optionally as at a past date (DU-02).',
        security: [{ bearerAuth: [] }],
        // `asOf` omitted means now, which is what every existing caller
        // sends. Given a date, the report is what was owed ON that day:
        // invoices issued after it are excluded and settlements dated after
        // it are not counted. A period-end pack passes the period end here
        // rather than re-deriving an as-at aging of its own — that
        // arithmetic belongs to the service that owns the figure (A6).
        querystring: z.object({ asOf: z.coerce.date().optional() }),
        response: { 200: ClientDueReportDtoSchema },
      },
    },
    async (request) => {
      const report = await clientDueService.getClientDueReport(request.query.asOf);
      return toClientDueReportDto(report);
    },
  );
}
