import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { openingBalanceService } from '../services/opening-balance-service/opening-balance.service.js';
import { MoneyString, UuidString } from './shared-schemas.js';

/**
 * The opening-balance wizard (FR-06, AC-189).
 *
 * A business migrating in does not start at zero — it starts with what it
 * already owns and owes. Without this its first Balance Sheet is simply
 * wrong, and every ratio derived from it is wrong with it.
 */
const OpeningBalanceLineSchema = z
  .object({
    accountId: UuidString,
    debit: MoneyString.optional(),
    credit: MoneyString.optional(),
    /// Required for a money-location GL account, so the LOCATION's live
    /// balance starts correct rather than only the GL account's.
    moneyAccountId: UuidString.optional(),
  })
  .refine((l) => (l.debit !== undefined) !== (l.credit !== undefined), {
    message: 'Give an opening balance on exactly one side',
  });

const PreviewSchema = z.object({
  totalDebit: MoneyString,
  totalCredit: MoneyString,
  difference: z.string(),
  balances: z.boolean(),
  suspense: z.object({ side: z.enum(['DEBIT', 'CREDIT']), amount: MoneyString }).nullable(),
});

export default async function openingBalanceRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post(
    '/opening-balances/preview',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['opening-balances'],
        summary: 'Check opening balances before posting them',
        description:
          'Shows the totals and any difference WITHOUT writing anything, so the wizard can ' +
          'tell the user what will happen before it happens.',
        security: [{ bearerAuth: [] }],
        body: z.object({ lines: z.array(OpeningBalanceLineSchema).min(1) }),
        response: { 200: PreviewSchema },
      },
    },
    async (request) => openingBalanceService.preview(request.body.lines),
  );

  r.post(
    '/opening-balances',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['opening-balances'],
        summary: 'Post the opening balances as one balanced entry',
        description:
          'If the submitted balances do not balance, the difference goes to a clearly named ' +
          'suspense account and a task is returned — the books balance from day one and the ' +
          'unexplained amount stays visible instead of being absorbed into equity.',
        security: [{ bearerAuth: [] }],
        body: z.object({
          asOfDate: z.coerce.date(),
          lines: z.array(OpeningBalanceLineSchema).min(1),
        }),
        response: {
          201: PreviewSchema.extend({
            journalEntryId: UuidString,
            referenceNumber: z.string(),
            unresolvedTask: z.string().nullable(),
          }),
        },
      },
    },
    async (request, reply) => {
      const result = await openingBalanceService.post({
        asOfDate: request.body.asOfDate,
        lines: request.body.lines,
        createdByFounderId: request.user.founderId,
      });
      return reply.code(201).send(result);
    },
  );

  r.get(
    '/opening-balances/suspense',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['opening-balances'],
        summary: 'How much of the opening balance is still unexplained',
        security: [{ bearerAuth: [] }],
        response: { 200: z.object({ balance: MoneyString, resolved: z.boolean() }) },
      },
    },
    async () => {
      const balance = await openingBalanceService.outstandingSuspense();
      return { balance: balance.toFixed(2), resolved: balance.isZero() };
    },
  );
}
