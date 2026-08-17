import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { verificationReportService } from '../services/verification-report-service/verification-report.service.js';

const CheckStatusSchema = z.enum(['PASS', 'FAIL', 'WARNING']);

/**
 * The user-facing Verification Report (FR-192, FR-193).
 *
 * The Verification Engine has run since Phase 1A and has only ever been
 * reachable from a CLI. This is the first time a user can ask "are my books
 * OK?" and get an answer.
 */
export default async function verificationRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/verification/report',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['integrity'],
        summary: 'Are my books internally consistent?',
        description:
          'Runs every ledger invariant on demand and returns the result in plain language. ' +
          'The report always states what these checks CANNOT catch (AC-078, FR-63) — a clean ' +
          'result that implied more than it proved would be worse than no result.',
        security: [{ bearerAuth: [] }],
        response: {
          200: z.object({
            generatedAt: z.string(),
            overallStatus: CheckStatusSchema,
            headline: z.string(),
            summary: z.string(),
            passed: z.number().int(),
            failed: z.number().int(),
            warnings: z.number().int(),
            findings: z.array(
              z.object({
                id: z.string(),
                status: CheckStatusSchema,
                title: z.string(),
                plainLanguage: z.string(),
              }),
            ),
            limitations: z.array(z.string()),
          }),
        },
      },
    },
    async () => verificationReportService.run(),
  );
}
