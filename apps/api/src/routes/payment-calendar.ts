import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  PaymentCalendarDtoSchema,
  toPaymentCalendarDto,
} from '../api-contracts/payment-calendar.js';
import { paymentCalendarService } from '../services/payment-calendar-service/payment-calendar.service.js';

/**
 * The payment calendar (FR-86).
 *
 * Controller responsibilities only: parse a window, call the service, map
 * the result. Every figure, every running balance and the shortfall verdict
 * are decided in `PaymentCalendarService` — a calendar is exactly the
 * endpoint where it would be tempting to let the route "just total the
 * rows", and the totals it returns have to be the same ones any other
 * caller of the service would get.
 *
 * Read-only. Nothing here writes, and nothing here posts money anywhere —
 * this screen tells a founder what is coming, it does not act on it.
 */

const DateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');

/** A bare date means the whole of that UTC day, always. The service pins
 * its own boundaries to UTC for the same reason (see its date helpers);
 * parsing here in local time would let the host's zone move a due date by
 * a day before the service ever saw it. */
function toUtcDate(dateOnly: string): Date {
  return new Date(`${dateOnly}T00:00:00.000Z`);
}

export default async function paymentCalendarRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/payment-calendar',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['payment-calendar'],
        summary: 'What you owe and when, set against the money you will have',
        description:
          'Bills, subscription renewals and loan repayments due in a window, against current ' +
          'money-location balances and the receipts you are expecting. Money that already ' +
          'exists and money that has only been promised are returned as separate figures and ' +
          'are never summed together: every entry carries a `basis` of RECORDED or EXPECTED, ' +
          'and each week carries two running balances — one counting only money you have, one ' +
          'counting promises too. The shortfall is decided from the first of those. Defaults ' +
          'to the next 90 days from today (UTC).',
        security: [{ bearerAuth: [] }],
        querystring: z.object({
          from: DateOnly.optional(),
          to: DateOnly.optional(),
        }),
        response: { 200: PaymentCalendarDtoSchema },
      },
    },
    async (request) => {
      const { from, to } = request.query;
      const calendar = await paymentCalendarService.getCalendar({
        ...(from ? { from: toUtcDate(from) } : {}),
        ...(to ? { to: toUtcDate(to) } : {}),
      });
      return toPaymentCalendarDto(calendar);
    },
  );
}
