import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { toAccountantPackDto, toDataExportDto } from '../api-contracts/export.js';
import { exportService } from '../services/export-service/export.service.js';
import {
  ARCHIVE_CONTENT_TYPE,
  archiveFilename,
  streamPackArchive,
} from '../services/export-service/pack-archive.js';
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
          'Documents are returned as headers and rows rather than as files, so a screen can ' +
          'render the manifest and save any single document with the CSV writer it already ' +
          'has. For the whole pack as one file, see the archive endpoint below — it is ' +
          'assembled from exactly this object.',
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

  /**
   * The same pack, as ONE file — FR-203's "one download", literally.
   *
   * The body is bytes, so there is no response schema: declaring one would
   * hand the archive to a JSON serializer. The route computes nothing of
   * its own either; it asks for the pack the endpoint above returns and
   * hands it to the packaging step.
   *
   * The pack is assembled BEFORE a byte is sent, which is what lets a bad
   * period still fail as a clean 400 rather than as a truncated download.
   * Once the stream starts, no status code is available any more.
   */
  r.get(
    '/exports/accountant-pack/archive',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['exports'],
        summary: 'The Accountant Pack for a period, as one zip file (FR-203)',
        description:
          'A zip containing every INCLUDED document under its own filename — balance-sheet.csv, ' +
          'general-ledger.csv, and so on — rather than one combined sheet, because that is what ' +
          'an accountant asks for. ' +
          'The manifest travels INSIDE the archive as manifest.csv, so the account the pack ' +
          'gives of itself reaches whoever opens the files rather than only whoever called the ' +
          'API: what it contains, what is deliberately absent and why, and what could not be ' +
          'produced. READ-ME-FIRST.txt states the same thing in prose. ' +
          'Every caveat also travels beside the file it is about as <name>.caveats.txt, because ' +
          'a zip is opened one file at a time and a file read on its own carries none of what ' +
          'the manifest says about it. ' +
          'AR and AP aging are dated at the PERIOD END, not at the moment the pack was ' +
          'produced: both due reports are asked for an as-at date, so a pack for a closed ' +
          'period carries the aging as it stood on the closing date. ' +
          'The archive is streamed as it is built and carries no Content-Length: its compressed ' +
          'size is not known until the last byte.',
        security: [{ bearerAuth: [] }],
        querystring: z.object({ startDate: DateOnly, endDate: DateOnly }),
      },
    },
    async (request, reply) => {
      const pack = await exportService.getAccountantPack({
        startDate: startOfUtcDay(request.query.startDate),
        endDate: endOfUtcDay(request.query.endDate),
      });

      const archive = streamPackArchive(pack);
      // A truncated zip opens as a corrupt file rather than as an error, so
      // the failure has to reach the log even though it can no longer reach
      // the client.
      archive.on('error', (error) => {
        request.log.error({ err: error }, 'The Accountant Pack archive failed while streaming');
      });

      return (
        reply
          .header('Content-Type', ARCHIVE_CONTENT_TYPE)
          .header('Content-Disposition', `attachment; filename="${archiveFilename(pack.manifest)}"`)
          // A pack is a pure function of the books at the moment it was
          // produced; a cached copy would be a statement about a different
          // moment than its own manifest claims.
          .header('Cache-Control', 'no-store')
          .send(archive)
      );
    },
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
