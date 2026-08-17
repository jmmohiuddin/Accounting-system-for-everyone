import { JournalEntryType } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { toJournalEntryDto, toReversalResultDto } from '../api-contracts/journal.js';
import { journalPostingService } from '../services/journal-posting/journal-posting.service.js';
import { manualJournalEntryService } from '../services/journal-posting/manual-entry.service.js';
import { journalQueryService } from '../services/journal-query-service/journal-query.service.js';
import { transactionEngine } from '../services/transaction-engine/transaction-engine.service.js';
import {
  InvestCapitalSchema,
  RecordClientPaymentSchema,
  RecordExpenseSchema,
  RecordIncomeSchema,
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
 * The one exception to "the engine's own schema" is `manual-entry` (FR-40),
 * which has no fixed-shape engine input to mirror because its lines are
 * whatever the caller wrote — its body is declared below and Manual Journal
 * Entry Service owns everything about it that is a rule rather than a shape.
 *
 * No accounting logic here: every action delegates to Transaction Engine /
 * Manual Journal Entry Service / Journal Posting Service, which remain the
 * only paths to the ledger.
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
// Invest/Return/Withdraw share one identical input shape in the engine
// (founderEquityActionSchema) — one route body serves all three.
const EquityActionBody = InvestCapitalSchema.omit(omitActor);
const VendorBody = RecordVendorPaymentSchema.omit(omitActor);
const ClientBody = RecordClientPaymentSchema.omit(omitActor);

/**
 * FR-40 — the manual, multi-line entry. The one body on this route whose
 * lines the caller writes; see `services/journal-posting/manual-entry.service.ts`
 * for what is checked and why.
 *
 * ── What is deliberately NOT checked here ──────────────────────────────
 *
 * The obvious things to add to this schema are `lines.min(2)` and a refine
 * that a line carries exactly one side. Both are left out on purpose. A zod
 * failure reaches the client as `"Request validation failed"` with the
 * detail buried in an issue list (plugins/error-handler.ts) — so expressing
 * a rule here REPLACES a sentence the user can act on ("Line 2: put the
 * amount on one side only, not on both") with one they cannot. Those rules
 * live one layer down, where `ValidationError` carries its own copy:
 * minimum lines in Manual Journal Entry Service (V-01), and side/sign/zero
 * in `validateLines`, which every posting path already goes through.
 *
 * What is left is SHAPE — the things that are not a rule anyone can be
 * advised about, and that would otherwise fail somewhere much worse:
 *
 *  - the amount is a fixed-precision decimal STRING, never a JavaScript
 *    number, because a float cannot hold `0.10` and a ledger built on one
 *    is wrong in the third decimal from the first entry;
 *  - at most two decimal places. This one is load-bearing rather than
 *    cosmetic: `journal_lines.debit` is NUMERIC(18,2), so a sub-paisa
 *    amount is rounded by PostgreSQL AFTER the service has summed it at
 *    full precision — an entry that balances in application code and does
 *    not balance in the database. Trigger 1 catches it (proved in
 *    manual-entry.service.test.ts), and the request has no business
 *    getting that far.
 */
const ManualAmount = z
  .string()
  .regex(/^-?\d+(\.\d{1,2})?$/, 'Enter an amount with at most 2 decimal places');

const ManualLineBody = z.object({
  accountId: UuidString,
  debit: ManualAmount.optional(),
  credit: ManualAmount.optional(),
  moneyAccountId: UuidString.optional(),
  founderId: UuidString.optional(),
});

const ManualEntryBody = z.object({
  entryDate: z.coerce.date().optional(),
  // Mandatory (Architecture EQ-01), because this entry posts as
  // FORMAL_EQUITY_ADJUSTMENT and has no other field that records what it
  // was for. See the service's header for why that type.
  reason: z.string().trim().min(1).max(1000),
  // An upper bound so a malformed or hostile request cannot ask the server
  // to insert an unbounded number of rows inside one SERIALIZABLE
  // transaction. Far above any real compound entry; the LOWER bound (V-01,
  // at least two) is the service's, for the reason above.
  lines: z.array(ManualLineBody).max(200),
});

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
  post('capital-investment', 'Invest founder capital', EquityActionBody, (i) =>
    transactionEngine.investCapital(i),
  );
  post('capital-return', 'Return founder capital (BR-25 capped)', EquityActionBody, (i) =>
    transactionEngine.returnCapital(i),
  );
  post('profit-withdrawal', 'Withdraw founder profit (WD-02 floored)', EquityActionBody, (i) =>
    transactionEngine.withdrawProfit(i),
  );
  post('vendor-payment', 'Record a vendor payment', VendorBody, (i) =>
    transactionEngine.recordVendorPayment(i),
  );
  post('client-payment', 'Record a client payment', ClientBody, (i) =>
    transactionEngine.recordClientPayment(i),
  );
  post(
    'manual-entry',
    'Post a manual multi-line entry (FR-40) — arbitrary lines, any accounts',
    ManualEntryBody,
    (i) => manualJournalEntryService.post(i),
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
      return reply.status(201).send(toReversalResultDto(result));
    },
  );
}
