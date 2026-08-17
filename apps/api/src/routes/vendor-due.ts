import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  toBillDto,
  toBillWithDetailsDto,
  toPaymentDto,
  toVendorDto,
  toVendorDueReportDto,
} from '../api-contracts/vendor-due.js';
import { vendorDueService } from '../services/vendor-due-service/vendor-due.service.js';
import {
  BillDtoSchema,
  BillWithDetailsDtoSchema,
  PaymentDtoSchema,
  UuidString,
  VendorDtoSchema,
  VendorDueReportDtoSchema,
} from './shared-schemas.js';

/**
 * Vendor Due endpoints (Architecture §14.2, founder decisions
 * 2026-07-23). Controller responsibilities only — every RULE (bill
 * numbering, due/aging/overdue, the atomic payment-plus-journal write)
 * lives in VendorDueService. Mirrors routes/client-due.ts, minus VAT.
 *
 * `dueDate` on bill creation was MANDATORY (founder decision 2026-07-23);
 * FR-70 made it optional, derived from the vendor's `paymentTermDays` when
 * absent and taken verbatim when present. See CreateBillInput.dueDate for
 * why both halves are kept.
 */

const DateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');
const DecimalString = z.string().regex(/^\d+(\.\d{1,2})?$/, 'Expected a positive decimal amount');

function toUtcDate(dateOnly: string): Date {
  return new Date(`${dateOnly}T00:00:00.000Z`);
}

const CreateVendorBody = z.object({
  name: z.string().min(1),
  contactInfo: z.string().optional(),
  // FR-80 parity with CreateClientBody.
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

const UpdateVendorBody = z.object({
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

const CreateBillBody = z.object({
  vendorId: UuidString,
  categoryAccountCode: z.string().min(1),
  billDate: DateOnly.optional(),
  // Optional since FR-70 — omit it and the vendor's own payment terms
  // decide. Supplying one still wins, because a bill often carries a date
  // the vendor printed that is not their standard terms.
  dueDate: DateOnly.optional(),
  vendorReferenceNumber: z.string().optional(),
  lines: z.array(z.object({ description: z.string().min(1), amount: DecimalString })).min(1),
});

const RecordPaymentBody = z.object({
  amount: DecimalString,
  moneyAccountId: UuidString,
  paidDate: DateOnly.optional(),
});

export default async function vendorDueRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post(
    '/vendors',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['vendor-due'],
        summary: 'Create a Vendor',
        security: [{ bearerAuth: [] }],
        body: CreateVendorBody,
        response: { 201: VendorDtoSchema },
      },
    },
    async (request, reply) => {
      const vendor = await vendorDueService.createVendor(request.body);
      return reply.status(201).send(toVendorDto(vendor));
    },
  );

  r.get(
    '/vendors',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['vendor-due'],
        summary: 'List every Vendor',
        security: [{ bearerAuth: [] }],
        querystring: z.object({ includeArchived: z.coerce.boolean().optional() }),
        response: { 200: z.array(VendorDtoSchema) },
      },
    },
    async (request) => {
      const vendors = await vendorDueService.listVendors(request.query.includeArchived);
      return vendors.map(toVendorDto);
    },
  );

  r.get(
    '/vendors/:id',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['vendor-due'],
        summary: 'Get one Vendor',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 200: VendorDtoSchema },
      },
    },
    async (request) => {
      const vendor = await vendorDueService.getVendor(request.params.id);
      return toVendorDto(vendor);
    },
  );

  r.patch(
    '/vendors/:id',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['vendor-due'],
        summary: "Update a Vendor's name/contact info",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        body: UpdateVendorBody,
        response: { 200: VendorDtoSchema },
      },
    },
    async (request) => {
      const vendor = await vendorDueService.updateVendor(request.params.id, request.body);
      return toVendorDto(vendor);
    },
  );

  r.post(
    '/vendors/:id/archive',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['vendor-due'],
        summary: 'Archive a Vendor (DL-01 soft-delete)',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 204: z.void() },
      },
    },
    async (request, reply) => {
      await vendorDueService.archiveVendor(request.params.id);
      return reply.status(204).send();
    },
  );

  r.post(
    '/bills',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['vendor-due'],
        summary: 'Create a Bill (Trigger 9 internal numbering, founder-supplied due date)',
        security: [{ bearerAuth: [] }],
        body: CreateBillBody,
        response: { 201: BillWithDetailsDtoSchema },
      },
    },
    async (request, reply) => {
      const bill = await vendorDueService.createBill({
        vendorId: request.body.vendorId,
        categoryAccountCode: request.body.categoryAccountCode,
        billDate: request.body.billDate ? toUtcDate(request.body.billDate) : undefined,
        dueDate: request.body.dueDate ? toUtcDate(request.body.dueDate) : undefined,
        vendorReferenceNumber: request.body.vendorReferenceNumber,
        lines: request.body.lines,
        createdByFounderId: request.user.founderId,
      });
      return reply.status(201).send(toBillWithDetailsDto(bill));
    },
  );

  r.get(
    '/bills',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['vendor-due'],
        summary: 'List bills, each with its live-computed due/aging/overdue status',
        security: [{ bearerAuth: [] }],
        querystring: z.object({
          vendorId: UuidString.optional(),
          includeArchived: z.coerce.boolean().optional(),
        }),
        response: { 200: z.array(BillDtoSchema) },
      },
    },
    async (request) => {
      const dues = await vendorDueService.listBills(request.query);
      return dues.map(toBillDto);
    },
  );

  r.get(
    '/bills/:id',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['vendor-due'],
        summary: 'Get one Bill with its lines and payments',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 200: BillWithDetailsDtoSchema },
      },
    },
    async (request) => {
      const bill = await vendorDueService.getBill(request.params.id);
      return toBillWithDetailsDto(bill);
    },
  );

  r.post(
    '/bills/:id/archive',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['vendor-due'],
        summary: 'Archive a Bill (DL-01 soft-delete)',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 204: z.void() },
      },
    },
    async (request, reply) => {
      await vendorDueService.archiveBill(request.params.id);
      return reply.status(204).send();
    },
  );

  r.post(
    '/bills/:id/payments',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['vendor-due'],
        summary:
          'Record a Payment — atomically posts its journal entry too (Two-Check Rule/BR-19 may reject)',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        body: RecordPaymentBody,
        response: { 201: PaymentDtoSchema },
      },
    },
    async (request, reply) => {
      const payment = await vendorDueService.recordPayment({
        billId: request.params.id,
        amount: request.body.amount,
        moneyAccountId: request.body.moneyAccountId,
        paidDate: request.body.paidDate ? toUtcDate(request.body.paidDate) : undefined,
        createdByFounderId: request.user.founderId,
      });
      return reply.status(201).send(toPaymentDto(payment));
    },
  );

  r.get(
    '/vendor-due',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['vendor-due'],
        summary:
          'Company-wide Vendor Due report — per vendor, aging buckets, overdue total. ' +
          'Optionally as at a past date (DU-02).',
        security: [{ bearerAuth: [] }],
        // See the receivables twin in client-due.ts for what `asOf` means
        // and why the pack passes a date rather than computing one.
        querystring: z.object({ asOf: z.coerce.date().optional() }),
        response: { 200: VendorDueReportDtoSchema },
      },
    },
    async (request) => {
      const report = await vendorDueService.getVendorDueReport(request.query.asOf);
      return toVendorDueReportDto(report);
    },
  );
}
