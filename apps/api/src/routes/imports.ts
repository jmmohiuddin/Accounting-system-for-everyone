import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  toImportCatalogDto,
  toImportMappingPreviewDto,
  toImportPlanDto,
  toImportResultDto,
} from '../api-contracts/import.js';
import { ValidationError } from '../errors/AppError.js';
import { importService } from '../services/import-service/import.service.js';
import type { ColumnMapping, ImportKind } from '../services/import-service/types.js';
import {
  ImportCatalogDtoSchema,
  ImportMappingPreviewDtoSchema,
  ImportPlanDtoSchema,
  ImportResultDtoSchema,
} from './shared-schemas.js';

/**
 * The CSV importer (FR-200).
 *
 * Three endpoints and one file upload each, mirroring the one multipart
 * endpoint this API already has (`reconciliation.ts` — `request.parts()`
 * read directly, because multipart is not JSON and a zod `body` schema
 * cannot describe it).
 *
 * ── Why the file is uploaded again for the commit ──────────────────────
 *
 * The dry-run keeps nothing. No row of the uploaded file is stored anywhere
 * between the two calls, so the commit re-reads the bytes the user is
 * committing rather than a server-side copy of bytes they uploaded earlier.
 *
 * That is a deliberate trade. Storing the parsed file would let the commit
 * take an id instead of a file — but it would also mean the thing committed
 * is a copy the user can no longer see, and the checksum on the audit event
 * would attest to the copy rather than to the file on their machine. It
 * would need a table, a lifetime for the rows, and a rule for what happens
 * to a plan whose books moved underneath it. Re-reading costs one upload of
 * a file that is, by nature, small enough to have been emailed.
 *
 * The commit is not "apply what the dry-run found" for the same reason: it
 * re-validates from scratch, inside its own write transaction. See
 * `import.service.ts` on why that is what makes a dry-run honest rather
 * than merely fast.
 */

const KIND_VALUES = [
  'CHART_OF_ACCOUNTS',
  'CLIENTS',
  'VENDORS',
  'OPENING_BALANCES',
  'TRANSACTIONS',
] as const;

const ImportFields = z.object({
  kind: z.enum(KIND_VALUES),
  /** JSON, and OPTIONAL: omitted means "use what auto-detection found",
   * which is the ordinary path. Present means the user corrected the
   * mapping on the preview screen. */
  mapping: z.string().optional(),
});

interface UploadedImport {
  kind: ImportKind;
  fileName: string;
  csvContent: string;
  mapping?: ColumnMapping;
}

/** One reader for all three endpoints, so they cannot drift into accepting
 * subtly different things — the same reasoning `PeriodQuery` is declared
 * once for in `reports.ts`. */
async function readUpload(request: {
  parts: () => AsyncIterableIterator<
    | { type: 'file'; filename: string; toBuffer: () => Promise<Buffer> }
    | { type: 'field'; fieldname: string; value: unknown }
  >;
}): Promise<UploadedImport> {
  let csvContent: string | null = null;
  let fileName: string | null = null;
  const fields: Record<string, string> = {};

  for await (const part of request.parts()) {
    if (part.type === 'file') {
      fileName = part.filename;
      csvContent = (await part.toBuffer()).toString('utf8');
    } else {
      fields[part.fieldname] = part.value as string;
    }
  }

  if (!csvContent || !fileName) {
    throw new ValidationError('Choose a file to import.');
  }

  const parsed = ImportFields.parse(fields);

  let mapping: ColumnMapping | undefined;
  if (parsed.mapping) {
    let raw: unknown;
    try {
      raw = JSON.parse(parsed.mapping);
    } catch {
      throw new ValidationError('The column mapping could not be read.');
    }
    // A mapping is `field -> header or nothing`. Validated here rather than
    // trusted: it arrives as free-form JSON from a browser, and a mapping
    // pointing at a header shape the importer does not expect would surface
    // much later as an empty column.
    mapping = z.record(z.string().nullable()).parse(raw);
  }

  return {
    kind: parsed.kind,
    fileName,
    csvContent,
    ...(mapping ? { mapping } : {}),
  };
}

export default async function importRoutes(app: FastifyInstance) {
  const r = app.withTypeProvider<ZodTypeProvider>();

  r.get(
    '/imports/catalog',
    {
      preHandler: app.requireFounder,
      schema: {
        tags: ['imports'],
        summary: 'What can be imported, and what each file needs (FR-200)',
        description:
          'The kinds this build can import, each with the columns it reads and a sentence ' +
          'saying what one row of that file is. Also names the kind FR-200 asks for that this ' +
          'build cannot import, with the reason — a founder looking for it needs to be told ' +
          'why it is absent rather than left to conclude the feature is broken.',
        security: [{ bearerAuth: [] }],
        response: { 200: ImportCatalogDtoSchema },
      },
    },
    async () => toImportCatalogDto(),
  );

  r.post(
    '/imports/preview',
    {
      preHandler: app.requireFounder,
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
      schema: {
        tags: ['imports'],
        summary: "Read a file's headers and guess the columns (FR-200)",
        description:
          'Header auto-detection and the mapping preview. Matches a header to a column on its ' +
          'letters and digits alone, so Account Code, account_code and ACCOUNT-CODE all land — ' +
          'and matches EXACTLY, never fuzzily, because a near-match on an accounting column ' +
          'produces a file that imports and is wrong. Returns the first rows AS THE MAPPING ' +
          'READS THEM, which is the only way to check a mapping. Writes nothing and validates ' +
          'no business rule.',
        security: [{ bearerAuth: [] }],
        response: { 200: ImportMappingPreviewDtoSchema },
      },
    },
    async (request) => {
      const upload = await readUpload(request as never);
      return toImportMappingPreviewDto(importService.preview(upload));
    },
  );

  r.post(
    '/imports/dry-run',
    {
      preHandler: app.requireFounder,
      config: { rateLimit: { max: 30, timeWindow: '1 minute' } },
      schema: {
        tags: ['imports'],
        summary: 'Validate the whole file and report every row, writing nothing (FR-200)',
        description:
          'Runs the identical validation the commit runs, in the identical kind of write ' +
          'transaction, and rolls it back. Every row is reported: errors block the file, ' +
          'warnings do not. A row dated inside a closed or locked period is refused HERE, by ' +
          'row, with the period named — the database trigger that enforces the lock cannot say ' +
          'that during a dry-run, because a dry-run inserts nothing for it to fire on.',
        security: [{ bearerAuth: [] }],
        response: { 200: ImportPlanDtoSchema },
      },
    },
    async (request) => {
      const upload = await readUpload(request as never);
      return toImportPlanDto(await importService.dryRun(upload));
    },
  );

  r.post(
    '/imports/commit',
    {
      preHandler: app.requireFounder,
      config: { rateLimit: { max: 10, timeWindow: '1 minute' } },
      schema: {
        tags: ['imports'],
        summary: 'Import the file — all of it, or none of it (FR-200)',
        description:
          'One database transaction for the whole file. It re-validates first, inside that same ' +
          'transaction, so the check and the writes see one snapshot; if anything is wrong the ' +
          'transaction is abandoned and NOTHING is written, whatever an earlier dry-run said. ' +
          'Every journal entry it posts goes through the ordinary posting gateway with every ' +
          'trigger live, and carries a shared source id so the whole import can be reversed as ' +
          'one. The import is recorded as a single audit event with its row count and the ' +
          "checksum of the file's bytes.",
        security: [{ bearerAuth: [] }],
        response: { 201: ImportResultDtoSchema },
      },
    },
    async (request, reply) => {
      const upload = await readUpload(request as never);
      const result = await importService.commit({
        ...upload,
        createdByFounderId: request.user.founderId,
      });
      return reply.status(201).send(toImportResultDto(result));
    },
  );
}
