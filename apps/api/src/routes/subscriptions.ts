import { RecurringCycle } from '@prisma/client';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  toSubscriptionDto,
  toSubscriptionWithRenewalsDto,
} from '../api-contracts/subscriptions.js';
import { subscriptionService } from '../services/subscription-service/subscription.service.js';
import {
  SubscriptionDtoSchema,
  SubscriptionListResponseDtoSchema,
  SubscriptionWithRenewalsDtoSchema,
  UuidString,
} from './shared-schemas.js';

/**
 * Subscriptions & Renewals Register endpoints (Architecture §15, founder
 * decisions 2026-07-30). Controller responsibilities only — every RULE
 * (the atomic renewal-plus-journal write, renewal history, the reminder
 * window Policy read) lives in SubscriptionService.
 */

const DateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');
const DecimalString = z.string().regex(/^\d+(\.\d{1,2})?$/, 'Expected a positive decimal amount');

function toUtcDate(dateOnly: string): Date {
  return new Date(`${dateOnly}T00:00:00.000Z`);
}

const CreateSubscriptionBody = z.object({
  name: z.string().min(1),
  vendorId: UuidString.nullable().optional(),
  categoryAccountCode: z.string().min(1),
  amount: DecimalString,
  cycle: z.nativeEnum(RecurringCycle),
  nextRenewalDate: DateOnly,
  moneyAccountId: UuidString,
  owningFounderId: UuidString,
});

const UpdateSubscriptionBody = z.object({
  name: z.string().min(1).optional(),
  vendorId: UuidString.nullable().optional(),
  categoryAccountCode: z.string().min(1).optional(),
  amount: DecimalString.optional(),
  cycle: z.nativeEnum(RecurringCycle).optional(),
  moneyAccountId: UuidString.optional(),
  owningFounderId: UuidString.optional(),
});

const MarkRenewedBody = z.object({
  amount: DecimalString.optional(),
  moneyAccountId: UuidString.optional(),
  entryDate: DateOnly.optional(),
});

export default async function subscriptionRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.post(
    '/subscriptions',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['subscriptions'],
        summary:
          'Register a subscription (metadata only — no ledger write until the first renewal)',
        security: [{ bearerAuth: [] }],
        body: CreateSubscriptionBody,
        response: { 201: SubscriptionDtoSchema },
      },
    },
    async (request, reply) => {
      const subscription = await subscriptionService.createSubscription({
        name: request.body.name,
        vendorId: request.body.vendorId,
        categoryAccountCode: request.body.categoryAccountCode,
        amount: request.body.amount,
        cycle: request.body.cycle,
        nextRenewalDate: toUtcDate(request.body.nextRenewalDate),
        moneyAccountId: request.body.moneyAccountId,
        owningFounderId: request.body.owningFounderId,
        createdByFounderId: request.user.founderId,
      });
      return reply.status(201).send(toSubscriptionDto(subscription));
    },
  );

  r.get(
    '/subscriptions',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['subscriptions'],
        summary:
          'List subscriptions, plus the reminder window Policy value for "due soon" highlighting',
        security: [{ bearerAuth: [] }],
        querystring: z.object({
          includeArchived: z.coerce.boolean().optional(),
          vendorId: UuidString.optional(),
        }),
        response: { 200: SubscriptionListResponseDtoSchema },
      },
    },
    async (request) => {
      const [items, reminderWindowDays] = await Promise.all([
        subscriptionService.listSubscriptions(request.query),
        subscriptionService.getReminderWindowDays(),
      ]);
      return { items: items.map(toSubscriptionDto), reminderWindowDays };
    },
  );

  r.get(
    '/subscriptions/:id',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['subscriptions'],
        summary: 'Get one subscription with its full renewal history',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 200: SubscriptionWithRenewalsDtoSchema },
      },
    },
    async (request) => {
      const subscription = await subscriptionService.getSubscription(request.params.id);
      return toSubscriptionWithRenewalsDto(subscription);
    },
  );

  r.patch(
    '/subscriptions/:id',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['subscriptions'],
        summary:
          "Update a subscription's metadata (never nextRenewalDate — only Mark Renewed advances it)",
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        body: UpdateSubscriptionBody,
        response: { 200: SubscriptionDtoSchema },
      },
    },
    async (request) => {
      const subscription = await subscriptionService.updateSubscription(
        request.params.id,
        request.body,
      );
      return toSubscriptionDto(subscription);
    },
  );

  r.post(
    '/subscriptions/:id/archive',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['subscriptions'],
        summary: 'Archive a subscription (SUB-05 soft-delete — lapsed/cancelled, never deleted)',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        response: { 204: z.void() },
      },
    },
    async (request, reply) => {
      await subscriptionService.archiveSubscription(request.params.id);
      return reply.status(204).send();
    },
  );

  r.post(
    '/subscriptions/:id/renew',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['subscriptions'],
        summary:
          'Mark Renewed — atomically posts the journal entry, creates the renewal history record, and advances nextRenewalDate (Two-Check Rule/BR-19 may reject)',
        security: [{ bearerAuth: [] }],
        params: z.object({ id: UuidString }),
        body: MarkRenewedBody,
        response: { 200: SubscriptionDtoSchema },
      },
    },
    async (request) => {
      const subscription = await subscriptionService.markRenewed({
        recurringItemId: request.params.id,
        amount: request.body.amount,
        moneyAccountId: request.body.moneyAccountId,
        entryDate: request.body.entryDate ? toUtcDate(request.body.entryDate) : undefined,
        createdByFounderId: request.user.founderId,
      });
      return toSubscriptionDto(subscription);
    },
  );
}
