import { JournalEntryType } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { toJournalEntryDto } from '../api-contracts/journal.js';
import { journalPostingService } from '../services/journal-posting/journal-posting.service.js';
import { journalQueryService } from '../services/journal-query-service/journal-query.service.js';
import { transactionEngine } from '../services/transaction-engine/transaction-engine.service.js';
import {
  InvestCapitalSchema,
  RecordAssetConversionSchema,
  RecordClientPaymentSchema,
  RecordExpenseSchema,
  RecordIncomeSchema,
  RecordSubscriptionPaymentSchema,
  RecordVendorPaymentSchema,
} from '../services/transaction-engine/schemas.js';
import {
  JournalEntryDtoSchema,
  PaginationQuery,
  UuidString,
  paginatedSchema,
} from './shared-schemas.js';

/**
 * Journal endpoints — reads plus every founder-facing posting action.
 *
 * Request bodies are the Transaction Engine's OWN zod schemas minus
 * `createdByFounderId`: the acting founder is always the authenticated
 * token's founder (Architecture BR-03 "who did it"), never a value a
 * client chooses — a founder cannot post as the other founder by editing
 * a request body. The engine re-validates the full input internally
 * (defense in depth); this route-level schema exists for the OpenAPI
 * document and early 400s.
 *
 * No accounting logic here: every action delegates to Transaction Engine /
 * Journal Posting Service, which remain the only paths to the ledger.
 */

const omitActor = { createdByFounderId: true } as const;

const ExpenseBody = RecordExpenseSchema.omit(omitActor);
const IncomeBody = RecordIncomeSchema.omit(omitActor);
const TransferBody = z
  .object({
    fromMoneyAccountId: UuidString,
    toMoneyAccountId: UuidString,
    amount: z.string(),
    entryDate: z.coerce.date().optional(),
  })
  .refine((data) => data.fromMoneyAccountId !== data.toMoneyAccountId, {
    message: 'Cannot transfer a Money Location to itself',
    path: ['toMoneyAccountId'],
  });
const AssetConversionBody = RecordAssetConversionSchema.omit(omitActor);
// Invest/Return/Withdraw share one identical input shape in the engine
// (founderEquityActionSchema) — one route body serves all three.
const EquityActionBody = InvestCapitalSchema.omit(omitActor);
const SubscriptionBody = RecordSubscriptionPaymentSchema.omit(omitActor);
const VendorBody = RecordVendorPaymentSchema.omit(omitActor);
const ClientBody = RecordClientPaymentSchema.omit(omitActor);

export default async function journalRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  // ── Reads ────────────────────────────────────────────────────────────

  r.get(
    '/journal',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['journal'],
        summary: 'List journal entries (filtered, cursor-paginated)',
        security: [{ bearerAuth: [] }],
        querystring: PaginationQuery.extend({
          entryType: z.nativeEnum(JournalEntryType).optional(),
          founderId: UuidString.optional(),
          accountId: UuidString.optional(),
          moneyAccountId: UuidString.optional(),
          dateFrom: z.coerce.date().optional(),
          dateTo: z.coerce.date().optional(),
        }),
        response: { 200: paginatedSchema(JournalEntryDtoSchema) },
      },
    },
    async (request) => {
      const { limit, cursor, ...filters } = request.query;
      const page = await journalQueryService.list(filters, { limit, cursor });
      return { items: page.entries.map(toJournalEntryDto), nextCursor: page.nextCursor };
    },
  );

  r.get(
    '/journal/by-reference/:referenceNumber',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['journal'],
        summary: 'One journal entry by its JE-YYYY-NNNNNN reference number',
        security: [{ bearerAuth: [] }],
        params: z.object({ referenceNumber: z.string().regex(/^JE-\d{4}-\d{6}$/) }),
        response: { 200: JournalEntryDtoSchema },
      },
    },
    async (request) => {
      return toJournalEntryDto(
        await journalQueryService.getByReferenceNumber(request.params.referenceNumber),
      );
    },
  );

  r.get(
    '/journal/:id',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['journal'],
        summary: 'One journal entry with its lines',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 200: JournalEntryDtoSchema },
      },
    },
    async (request) => {
      return toJournalEntryDto(await journalQueryService.getById(request.params.id));
    },
  );

  // ── Posting actions ──────────────────────────────────────────────────

  type ActorInput<T> = T & { createdByFounderId: string };
  function withActor<T extends object>(
    request: { user: { founderId: string } },
    body: T,
  ): ActorInput<T> {
    return { ...body, createdByFounderId: request.user.founderId };
  }

  const post = <Body extends z.ZodTypeAny>(
    path: string,
    summary: string,
    body: Body,
    handler: (
      input: ActorInput<z.output<Body>>,
    ) => ReturnType<typeof transactionEngine.recordExpense>,
  ) => {
    r.post(
      `/journal/${path}`,
      {
        preHandler: app.requireFounder,
        schema: {
          tags: ['journal-actions'],
          summary,
          security: [{ bearerAuth: [] }],
          body,
          response: { 201: JournalEntryDtoSchema },
        },
      },
      async (request, reply) => {
        const entry = await handler(withActor(request, request.body as z.output<Body>));
        return reply.status(201).send(toJournalEntryDto(entry));
      },
    );
  };

  post('expense', 'Record an expense', ExpenseBody, (i) => transactionEngine.recordExpense(i));
  post('income', 'Record income', IncomeBody, (i) => transactionEngine.recordIncome(i));
  post('transfer', 'Move money between Money Locations', TransferBody, (i) =>
    transactionEngine.recordTransfer(i),
  );
  post('asset-conversion', 'Record buying a company asset', AssetConversionBody, (i) =>
    transactionEngine.recordAssetConversion(i),
  );
  post('capital-investment', 'Invest founder capital', EquityActionBody, (i) =>
    transactionEngine.investCapital(i),
  );
  post('capital-return', 'Return founder capital (BR-25 capped)', EquityActionBody, (i) =>
    transactionEngine.returnCapital(i),
  );
  post('profit-withdrawal', 'Withdraw founder profit (WD-02 floored)', EquityActionBody, (i) =>
    transactionEngine.withdrawProfit(i),
  );
  post('subscription-payment', 'Record a subscription payment', SubscriptionBody, (i) =>
    transactionEngine.recordSubscriptionPayment(i),
  );
  post('vendor-payment', 'Record a vendor payment', VendorBody, (i) =>
    transactionEngine.recordVendorPayment(i),
  );
  post('client-payment', 'Record a client payment', ClientBody, (i) =>
    transactionEngine.recordClientPayment(i),
  );

  // ── Reversal ─────────────────────────────────────────────────────────

  r.post(
    '/journal/:id/reverse',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['journal-actions'],
        summary: 'Reverse an entry (BR-02 correction; BR-26 atomic with any linked sweep)',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        body: z.object({ reason: z.string().max(1000).optional() }).optional(),
        response: {
          201: z.object({
            reversalOfOriginal: JournalEntryDtoSchema,
            reversalOfAllocation: JournalEntryDtoSchema.nullable(),
          }),
        },
      },
    },
    async (request, reply) => {
      const result = await journalPostingService.reverse({
        originalEntryId: request.params.id,
        createdByFounderId: request.user.founderId,
        reason: request.body?.reason,
      });
      return reply.status(201).send({
        reversalOfOriginal: toJournalEntryDto(result.reversalOfOriginal),
        reversalOfAllocation: result.reversalOfAllocation
          ? toJournalEntryDto(result.reversalOfAllocation)
          : null,
      });
    },
  );
}
