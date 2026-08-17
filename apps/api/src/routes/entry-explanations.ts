import { JournalEntryType } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { toEntryExplanationDto } from '../api-contracts/entry-explanation.js';
import { entryExplanationService } from '../services/entry-explanation/entry-explanation.service.js';
import { MoneyString, UuidString } from './shared-schemas.js';

/**
 * The plain-language confirmation an entry gets after it is posted
 * (FR-32, FR-33, FR-182).
 *
 * Its own file rather than another handler in `journal.ts` for one
 * reason: everything in `journal.ts` speaks the accountant's language,
 * and this endpoint exists precisely because that language is the
 * problem. Keeping them apart means the two vocabularies never drift
 * into each other's files.
 *
 * The response schemas are declared here rather than in
 * `shared-schemas.ts` because nothing else serves them — that file is
 * for shapes more than one route returns.
 */

const ExplainedSentenceDtoSchema = z.object({
  text: z.string(),
  amount: MoneyString.nullable(),
});

const EntryLineExplanationDtoSchema = z.object({
  lineId: UuidString,
  accountId: UuidString,
  accountName: z.string(),
  moneyAccountId: UuidString.nullable(),
  direction: z.enum(['UP', 'DOWN']),
  amount: MoneyString,
  sentence: ExplainedSentenceDtoSchema,
});

const EntryBalanceExplanationDtoSchema = z.object({
  scope: z.enum(['MONEY_LOCATION', 'LEDGER_POSITION']),
  moneyAccountId: UuidString.nullable(),
  accountId: UuidString.nullable(),
  name: z.string(),
  balance: MoneyString,
  sentence: ExplainedSentenceDtoSchema,
});

const EntryPartyDtoSchema = z.object({
  kind: z.enum(['CLIENT', 'VENDOR', 'OWNER']),
  id: UuidString,
  name: z.string(),
});

const EntryExplanationDtoSchema = z.object({
  entryId: UuidString,
  referenceNumber: z.string(),
  entryType: z.nativeEnum(JournalEntryType),
  date: z.string(),
  headline: ExplainedSentenceDtoSchema,
  moneyLocationName: z.string().nullable(),
  categoryName: z.string().nullable(),
  party: EntryPartyDtoSchema.nullable(),
  notes: z.array(z.string()),
  balances: z.array(EntryBalanceExplanationDtoSchema),
  lines: z.array(EntryLineExplanationDtoSchema),
});

export default async function entryExplanationRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/journal/:id/explanation',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['journal'],
        summary: 'What a posted entry did, in plain language',
        description:
          'Generated from the stored entry, never from the request that created it — so the ' +
          'confirmation can never describe something other than what was posted.',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 200: EntryExplanationDtoSchema },
      },
    },
    async (request) => {
      return toEntryExplanationDto(await entryExplanationService.explain(request.params.id));
    },
  );
}
