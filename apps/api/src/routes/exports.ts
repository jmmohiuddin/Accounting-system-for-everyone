import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { toAccountantPackDto, toDataExportDto } from '../api-contracts/export.js';
import { exportService } from '../services/export-service/export.service.js';
import { AccountantPackDtoSchema, DataExportDtoSchema } from './shared-schemas.js';

const DateOnly = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected YYYY-MM-DD');

function startOfUtcDay(dateOnly: string): Date {
  return new Date(`${dateOnly}T00:00:00.000Z`);
}

function endOfUtcDay(dateOnly: string): Date {
  return new Date(`${dateOnly}T23:59:59.999Z`);
}

/**
 * The two exports (FR-203, FR-204).
 *
 * Both are reads, both are `requireFounder`, and neither computes
 * anything: the pack assembles reports that already own their figures, and
 * the data export serializes stored rows.
 */
export default async function exportRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/exports/accountant-pack',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['exports'],
        summary: 'The Accountant Pack for a period — every MVP-tier document (FR-203)',
        description:
          'Assembled server-side as a manifest plus one CSV-shaped document per member: both ' +
          'trial balances, the general ledger, the three primary statements, AR and AP aging, ' +
          'the adjusting and closing entry listing, and the verification report. ' +
          'Every figure comes from the report service that owns it; this endpoint derives ' +
          'none. The manifest NAMES every member of the tier with one of three statuses — ' +
          'INCLUDED, ABSENT (deliberately not in this build, with the reason) or UNAVAILABLE ' +
          '(the report failed while this pack was assembled, with the failure quoted) — so the ' +
          'pack can never quietly ship fewer documents than it claims, and never ships an ' +
          'empty schedule for an engine that does not exist. ' +
          'Documents are returned as headers and rows rather than as files: a client writes ' +
          'them with the CSV writer it already has, and an archive or PDF step can be added ' +
          'later without re-assembling anything.',
        security: [{ bearerAuth: [] }],
        querystring: z.object({ startDate: DateOnly, endDate: DateOnly }),
        response: { 200: AccountantPackDtoSchema },
      },
    },
    async (request) =>
      toAccountantPackDto(
        await exportService.getAccountantPack({
          startDate: startOfUtcDay(request.query.startDate),
          endDate: endOfUtcDay(request.query.endDate),
        }),
      ),
  );

  r.get(
    '/exports/data',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['exports'],
        summary: 'Every business record, in a self-documenting open format (FR-204)',
        description:
          'One array per database table, in dependency order, with the format documented in ' +
          'the payload itself — the point of a data export is that it outlives this ' +
          'application, and a format documented only in the server is documented for whoever ' +
          'has the server. ' +
          'Nothing is derived: these are the stored rows, not a report. Balances and ' +
          'statements are computed from these rows at read time and never stored, so ' +
          'recomputing them from this file reproduces them exactly. ' +
          'Authentication material is withheld and named: the refresh-token table is excluded ' +
          'entirely and the password hash and encrypted TOTP secret are blanked, because this ' +
          'file is downloaded and mailed. Nothing financial is withheld. ' +
          'This is not a backup — a backup must round-trip credentials and is encrypted at ' +
          'rest; see the backup CLIs for disaster recovery.',
        security: [{ bearerAuth: [] }],
        response: { 200: DataExportDtoSchema },
      },
    },
    async () => toDataExportDto(await exportService.getDataExport()),
  );
}
