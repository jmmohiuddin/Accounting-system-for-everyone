import { AdjustmentStatus } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  toLoanCurrentLongTermSplitDto,
  toLoanDto,
  toLoanScheduleDto,
  toLoanWithScheduleDto,
} from '../api-contracts/loan.js';
import { loanService } from '../services/loan-service/loan.service.js';
import { IsoDateString, MoneyString, UuidString } from './shared-schemas.js';

/**
 * Loan register endpoints (FR-134, module M14). Controller
 * responsibilities only -- every RULE (the atomic drawdown-plus-schedule
 * write, the straight-line accrual and its once-only guarantee, the
 * current-vs-long-term split, the principal/interest split on repayment)
 * lives in LoanService.
 *
 * Response schemas are declared here rather than in shared-schemas.ts for
 * the same reason the DTO interfaces live in api-contracts/loan.ts -- see
 * that file's header.
 */

const DateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');
const DecimalString = z.string().regex(/^\d+(\.\d{1,2})?$/, 'Expected a positive decimal amount');
const NonNegativeDecimalString = z
  .string()
  .regex(/^\d+(\.\d{1,2})?$/, 'Expected a non-negative decimal amount');
/** An annual rate as a decimal fraction, up to the column's own 6 decimal
 * places: '0.12' is 12% p.a. A string, never a JSON number -- a rate
 * multiplies money, so it inherits money's no-float rule. */
const RateString = z
  .string()
  .regex(/^\d+(\.\d{1,6})?$/, 'Expected an annual rate as a decimal fraction, e.g. 0.12 for 12%');

function toUtcDate(dateOnly: string): Date {
  return new Date(`${dateOnly}T00:00:00.000Z`);
}

const LoanScheduleDtoSchema = z.object({
  id: UuidString,
  loanId: UuidString,
  periodNumber: z.number().int(),
  dueDate: IsoDateString,
  principalPortion: MoneyString,
  interestPortion: MoneyString,
  closingBalance: MoneyString,
  status: z.nativeEnum(AdjustmentStatus),
  journalEntryId: UuidString.nullable(),
  postedAt: IsoDateString.nullable(),
});

const LoanDtoSchema = z.object({
  id: UuidString,
  lenderName: z.string(),
  principal: MoneyString,
  interestRate: z.string(),
  startDate: IsoDateString,
  termMonths: z.number().int(),
  notesPayableAccountId: UuidString,
  interestExpenseAccountId: UuidString,
  interestPayableAccountId: UuidString,
  drawdownJournalEntryId: UuidString.nullable(),
  createdByFounderId: UuidString,
  archivedAt: IsoDateString.nullable(),
  createdAt: IsoDateString,
});

const LoanWithScheduleDtoSchema = LoanDtoSchema.extend({
  schedule: z.array(LoanScheduleDtoSchema),
});

const LoanCurrentLongTermSplitDtoSchema = z.object({
  loanId: UuidString,
  asOfDate: IsoDateString,
  currentPortion: MoneyString,
  longTermPortion: MoneyString,
  outstandingPrincipal: MoneyString,
});

const LoanAccrualResultDtoSchema = z.object({
  accrued: LoanScheduleDtoSchema.nullable(),
  remaining: z.number().int(),
});

const LoanRepaymentResultDtoSchema = z.object({
  entryId: UuidString,
  referenceNumber: z.string(),
});

const CreateLoanBody = z.object({
  lenderName: z.string().min(1),
  principal: DecimalString,
  interestRate: RateString,
  startDate: DateOnly,
  termMonths: z.number().int().min(1),
  moneyAccountId: UuidString,
});

const AccrueInterestBody = z.object({
  /** Accrues the earliest period due at or before this date. */
  periodEnd: DateOnly,
});

const RecordRepaymentBody = z.object({
  principalAmount: NonNegativeDecimalString,
  interestAmount: NonNegativeDecimalString,
  moneyAccountId: UuidString,
  entryDate: DateOnly.optional(),
  note: z.string().optional(),
});

export default async function loanRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post(
    '/loans',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['loans'],
        summary:
          'Record a loan drawdown — atomically posts Dr Money / Cr Notes Payable and generates the full repayment schedule (FR-134)',
        security: [{ bearerAuth: [] }],
        body: CreateLoanBody,
        response: { 201: LoanWithScheduleDtoSchema },
      },
    },
    async (request, reply) => {
      const result = await loanService.createLoan({
        lenderName: request.body.lenderName,
        principal: request.body.principal,
        interestRate: request.body.interestRate,
        startDate: toUtcDate(request.body.startDate),
        termMonths: request.body.termMonths,
        moneyAccountId: request.body.moneyAccountId,
        createdByFounderId: request.user.founderId,
      });
      return reply.status(201).send(toLoanWithScheduleDto(result));
    },
  );

  r.get(
    '/loans',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['loans'],
        summary: 'List loans',
        security: [{ bearerAuth: [] }],
        querystring: z.object({ includeArchived: z.coerce.boolean().optional() }),
        response: { 200: z.array(LoanDtoSchema) },
      },
    },
    async (request) => {
      const loans = await loanService.listLoans(request.query);
      return loans.map(toLoanDto);
    },
  );

  r.get(
    '/loans/:id',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['loans'],
        summary: 'Get one loan with its full repayment and interest-accrual schedule',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 200: LoanWithScheduleDtoSchema },
      },
    },
    async (request) => {
      return toLoanWithScheduleDto(await loanService.getLoan(request.params.id));
    },
  );

  r.get(
    '/loans/:id/current-long-term-split',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['loans'],
        summary:
          'Current vs long-term split at a reporting date (F-42, AC-154) — the figures the Balance Sheet presents',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        querystring: z.object({ asOfDate: DateOnly }),
        response: { 200: LoanCurrentLongTermSplitDtoSchema },
      },
    },
    async (request) => {
      const asOfDate = toUtcDate(request.query.asOfDate);
      const split = await loanService.getCurrentLongTermSplit(request.params.id, asOfDate);
      return toLoanCurrentLongTermSplitDto(request.params.id, asOfDate, split);
    },
  );

  r.post(
    '/loans/:id/interest-accruals',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['loans'],
        summary:
          "Accrue one period's straight-line interest (F-45, AC-089) — Dr Interest Expense / Cr Interest Payable, as an adjusting entry. Idempotent: a period already accrued never posts twice (TR-JOB-01)",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        body: AccrueInterestBody,
        response: { 200: LoanAccrualResultDtoSchema },
      },
    },
    async (request) => {
      const result = await loanService.accrueInterest(
        request.params.id,
        toUtcDate(request.body.periodEnd),
      );
      return {
        accrued: result.accrued ? toLoanScheduleDto(result.accrued) : null,
        remaining: result.remaining,
      };
    },
  );

  r.post(
    '/loans/:id/repayments',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['loans'],
        summary:
          'Record a loan repayment — Dr Notes Payable (principal) and Dr Interest Payable (interest) against one credit to the Money Location',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        body: RecordRepaymentBody,
        response: { 201: LoanRepaymentResultDtoSchema },
      },
    },
    async (request, reply) => {
      const result = await loanService.recordRepayment({
        loanId: request.params.id,
        principalAmount: request.body.principalAmount,
        interestAmount: request.body.interestAmount,
        moneyAccountId: request.body.moneyAccountId,
        entryDate: request.body.entryDate ? toUtcDate(request.body.entryDate) : undefined,
        note: request.body.note,
        createdByFounderId: request.user.founderId,
      });
      return reply.status(201).send(result);
    },
  );

  r.post(
    '/loans/:id/archive',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['loans'],
        summary: 'Archive a loan (DL-01 soft-delete)',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 204: z.void() },
      },
    },
    async (request, reply) => {
      await loanService.archiveLoan(request.params.id);
      return reply.status(204).send();
    },
  );
}
