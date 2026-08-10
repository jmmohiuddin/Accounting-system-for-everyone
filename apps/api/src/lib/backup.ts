import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { Prisma, type PrismaClient } from '@prisma/client';
import { computeChecksum } from './document-storage.js';
import { encryptBuffer, decryptBuffer } from './backup-encryption.js';

/**
 * Backup Engine (Architecture §29, founder decision 2026-08-10) — core
 * export/restore logic shared by the three CLIs (backup-create,
 * backup-restore, backup-verify-drill). No `pg_dump`/Docker dependency
 * (founder decision: Prisma-native logical export) — every table is
 * read/written through this same Postgres connection.
 */

const require_ = createRequire(import.meta.url);
const PRISMA_CLI_ENTRY = require_.resolve('prisma/build/index.js');
if (!existsSync(PRISMA_CLI_ENTRY)) {
  throw new Error(`Could not resolve the local Prisma CLI entry point at ${PRISMA_CLI_ENTRY}`);
}

/** `prisma migrate deploy` against an arbitrary target database — used to
 * build a fresh schema before restoring data into it (both for a real
 * disaster-recovery restore and for a disposable verify-drill scratch DB).
 * Same technique as cli/verify-rollback.ts's `runPrismaCli`. */
export function applyMigrations(databaseUrl: string): void {
  execFileSync(
    process.execPath,
    [PRISMA_CLI_ENTRY, 'migrate', 'deploy', '--schema', 'prisma/schema.prisma'],
    {
      cwd: process.cwd(),
      env: { ...process.env, DATABASE_URL: databaseUrl },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  );
}

/**
 * Every application table, ordered so that every foreign key it holds
 * points at a table already inserted earlier in the list. Hand-maintained
 * and ground-truthed against the live database's actual FK constraints
 * (information_schema), the same trade-off cli/verify-rollback.ts already
 * makes with its own MIGRATIONS_NEWEST_FIRST list: simpler and more
 * reviewable than a generic topological sort, at the cost of needing an
 * update here whenever a migration adds a new table or a new
 * cross-table foreign key. `health_check` is deliberately excluded — it
 * is operational, not application data.
 */
export const TABLE_RESTORE_ORDER: readonly string[] = [
  'founders',
  'money_accounts',
  'clients',
  'vendors',
  'tags',
  'fiscal_periods',
  'policies',
  'reference_number_counters',
  'invoice_number_counters',
  'bill_number_counters',
  'accounts',
  'refresh_tokens',
  'deals',
  'entity_tags',
  'bills',
  'bill_lines',
  'budgets',
  'recurring_items',
  'invoices',
  'invoice_lines',
  'journal_entries',
  'journal_lines',
  'assets',
  'office_expenses',
  'payments',
  'receipts',
  'recurring_item_renewals',
  'statement_imports',
  'statement_lines',
  'reconciliation_matches',
  'reconciliation_reports',
  'documents',
  'audit_events',
];

/** Tables with a nullable self-referencing foreign key (journal_entries:
 * reversal_of_entry_id/source_entry_id; documents: version_of_document_id).
 * Exporting and restoring these ordered by creation time guarantees a row
 * is always inserted after whatever earlier row it points back to —
 * avoiding a two-pass insert-then-UPDATE, which trg_5's unconditional
 * immutability trigger would reject outright for journal_entries anyway. */
const SELF_REFERENCING_ORDER_COLUMN: Readonly<Record<string, string>> = {
  journal_entries: 'server_created_at',
  documents: 'created_at',
};

/** BEFORE INSERT triggers that unconditionally overwrite a column with a
 * server-generated value (reference/invoice/bill number) and bump a
 * sequence counter as a side effect. Restoring historical rows through
 * these would silently discard the original numbers and desynchronize the
 * counters — so they're disabled for the duration of the restore
 * transaction and re-enabled before commit. Every other trigger (balance,
 * two-check, atomic reversal, immutability, audit immutability) is a pure
 * validator against already-valid historical data and is deliberately
 * left enabled during restore as a free extra integrity check. */
const IDENTITY_GENERATING_TRIGGERS: readonly { table: string; trigger: string }[] = [
  { table: 'journal_entries', trigger: 'trg_6_reference_number' },
  { table: 'invoices', trigger: 'trg_8_invoice_number' },
  { table: 'bills', trigger: 'trg_9_bill_number' },
];

const RESTORE_TRANSACTION_TIMEOUT_MS = 10 * 60 * 1000;

type TaggedValue = { __t: 'decimal' | 'date' | 'bigint'; v: string };

function isTaggedValue(value: unknown): value is TaggedValue {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    '__t' in value &&
    'v' in value
  );
}

/** Converts one raw-query row value into a JSON-safe value, tagging the
 * three JS types JSON can't represent losslessly: Decimal (money must
 * round-trip exactly, never through floating point), Date, and BigInt
 * (audit_events.sequence). Plain JSON column values (Policy.value,
 * AuditEvent.payload) recurse through untouched. */
function serializeValue(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (value instanceof Prisma.Decimal)
    return { __t: 'decimal', v: value.toString() } satisfies TaggedValue;
  if (value instanceof Date) return { __t: 'date', v: value.toISOString() } satisfies TaggedValue;
  if (typeof value === 'bigint')
    return { __t: 'bigint', v: value.toString() } satisfies TaggedValue;
  if (Array.isArray(value)) return value.map(serializeValue);
  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, serializeValue(v)]),
    );
  }
  return value;
}

/** Reverses `serializeValue`, reconstructing the exact JS types Prisma's
 * raw-query parameter binding expects. */
function deserializeValue(value: unknown): unknown {
  if (value === null || value === undefined) return null;
  if (isTaggedValue(value)) {
    if (value.__t === 'decimal') return new Prisma.Decimal(value.v);
    if (value.__t === 'date') return new Date(value.v);
    return BigInt(value.v);
  }
  if (Array.isArray(value)) return value.map(deserializeValue);
  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>).map(([k, v]) => [k, deserializeValue(v)]),
    );
  }
  return value;
}

export function serializeRow(row: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(row).map(([k, v]) => [k, serializeValue(v)]));
}

export function deserializeRow(row: Record<string, unknown>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(row).map(([k, v]) => [k, deserializeValue(v)]));
}

export type ExportedData = Record<string, Record<string, unknown>[]>;

export async function exportAllTables(client: PrismaClient): Promise<ExportedData> {
  const result: ExportedData = {};
  for (const table of TABLE_RESTORE_ORDER) {
    const orderColumn = SELF_REFERENCING_ORDER_COLUMN[table];
    const orderClause = orderColumn ? ` ORDER BY "${orderColumn}" ASC` : '';
    const rows = await client.$queryRawUnsafe<Record<string, unknown>[]>(
      `SELECT * FROM "${table}"${orderClause}`,
    );
    result[table] = rows.map(serializeRow);
  }
  return result;
}

interface ColumnInfo {
  name: string;
  udtName: string;
}

async function getColumnInfo(
  client: Prisma.TransactionClient,
  table: string,
): Promise<ColumnInfo[]> {
  const rows = await client.$queryRaw<{ column_name: string; udt_name: string }[]>`
    SELECT column_name, udt_name FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = ${table}
    ORDER BY ordinal_position
  `;
  return rows.map((r) => ({ name: r.column_name, udtName: r.udt_name }));
}

/** Every column gets an explicit cast to its own actual Postgres type,
 * not just uuid/jsonb — discovered live: enum columns (MoneyAccountType,
 * JournalEntryType, ...) reject an untyped text-bound parameter exactly
 * the same way uuid does ("column is of type X but expression is of type
 * text"). Casting a built-in type to itself (`::"int4"`, `::"text"`, ...)
 * is a harmless no-op, so one uniform rule covers both cases instead of
 * hand-maintaining a list of "which types need this". */
function castSuffixFor(udtName: string): string {
  return `::"${udtName}"`;
}

/** Restores every table's rows into `client`'s target database, inside a
 * single transaction: disables the three identity-generating triggers,
 * inserts every row in TABLE_RESTORE_ORDER (each column explicitly cast
 * per its actual Postgres type — uuid/jsonb columns need this; everything
 * else is safely inferred from the INSERT target, same reasoning as
 * cli/verify-rollback.ts's own raw INSERTs), then re-enables the
 * triggers. A failure anywhere rolls back the whole transaction,
 * including the trigger toggles. */
export async function restoreAllTables(client: PrismaClient, data: ExportedData): Promise<void> {
  await client.$transaction(
    async (tx) => {
      for (const { table, trigger } of IDENTITY_GENERATING_TRIGGERS) {
        await tx.$executeRawUnsafe(`ALTER TABLE "${table}" DISABLE TRIGGER "${trigger}"`);
      }

      for (const table of TABLE_RESTORE_ORDER) {
        const rows = data[table] ?? [];
        if (rows.length === 0) continue;

        const columns = await getColumnInfo(tx, table);
        const columnByName = new Map(columns.map((c) => [c.name, c]));

        for (const serializedRow of rows) {
          const row = deserializeRow(serializedRow);
          const names = Object.keys(row);
          if (names.length === 0) continue;

          const placeholders: string[] = [];
          const values: unknown[] = [];
          names.forEach((name, i) => {
            const udtName = columnByName.get(name)?.udtName ?? '';
            const cast = castSuffixFor(udtName);
            const value = row[name];
            const isJsonColumn = udtName === 'jsonb' || udtName === 'json';
            placeholders.push(`$${i + 1}${cast}`);
            values.push(isJsonColumn && value !== null ? JSON.stringify(value) : value);
          });

          const columnList = names.map((n) => `"${n}"`).join(', ');
          await tx.$executeRawUnsafe(
            `INSERT INTO "${table}" (${columnList}) VALUES (${placeholders.join(', ')})`,
            ...values,
          );
        }
      }

      // journal_entries' deferred constraint triggers (trg_1 balance,
      // trg_4 atomic reversal) queue their checks to fire at COMMIT --
      // Postgres refuses ALTER TABLE on a table with pending trigger
      // events, so they're flushed here first. This also means any
      // violation in the restored data surfaces right here, not silently
      // at COMMIT.
      await tx.$executeRawUnsafe('SET CONSTRAINTS ALL IMMEDIATE');

      for (const { table, trigger } of IDENTITY_GENERATING_TRIGGERS) {
        await tx.$executeRawUnsafe(`ALTER TABLE "${table}" ENABLE TRIGGER "${trigger}"`);
      }
    },
    { timeout: RESTORE_TRANSACTION_TIMEOUT_MS, maxWait: 10_000 },
  );
}

/** Whole-ledger balance check (BR-01's invariant): every posted journal
 * entry balances, so the sum of all debits must equal the sum of all
 * credits across the entire restored ledger. Used by backup-verify-drill
 * as its Trial Balance proof that a restored database is a real,
 * internally-consistent ledger and not just a pile of rows. */
export async function verifyTrialBalance(
  client: PrismaClient,
): Promise<{ totalDebit: string; totalCredit: string; balanced: boolean }> {
  const result = await client.$queryRaw<
    { total_debit: Prisma.Decimal; total_credit: Prisma.Decimal }[]
  >`
    SELECT COALESCE(SUM(debit), 0) AS total_debit, COALESCE(SUM(credit), 0) AS total_credit
    FROM journal_lines
  `;
  const totalDebit = result[0]?.total_debit ?? new Prisma.Decimal(0);
  const totalCredit = result[0]?.total_credit ?? new Prisma.Decimal(0);
  return {
    totalDebit: totalDebit.toString(),
    totalCredit: totalCredit.toString(),
    balanced: totalDebit.equals(totalCredit),
  };
}

export function countRowsPerTable(data: ExportedData): Record<string, number> {
  return Object.fromEntries(
    TABLE_RESTORE_ORDER.map((table) => [table, (data[table] ?? []).length]),
  );
}

// ── Bundle format ──────────────────────────────────────────────────────

export interface BackupManifest {
  version: 1;
  createdAt: string;
  tables: Record<string, number>;
  dataFile: { file: 'data.enc'; checksum: string };
  documents: { storageKey: string; file: string; checksum: string }[];
}

function manifestPath(bundleDir: string): string {
  return path.join(bundleDir, 'manifest.json');
}

export async function writeManifest(bundleDir: string, manifest: BackupManifest): Promise<void> {
  await writeFile(manifestPath(bundleDir), JSON.stringify(manifest, null, 2), 'utf-8');
}

export async function readManifest(bundleDir: string): Promise<BackupManifest> {
  const raw = await readFile(manifestPath(bundleDir), 'utf-8');
  return JSON.parse(raw) as BackupManifest;
}

/**
 * Resolves a manifest document entry to a real path strictly inside
 * `bundleDir/documents/`, or throws. `manifest.json` is unencrypted,
 * unsigned JSON (Security & Integrity Audit, 2026-08-11) — without this,
 * a tampered `storageKey`/`file` pair could make `backup:restore`/
 * `backup:verify-drill` write a decrypted file outside the intended
 * documents directory, or read real encrypted content under a mismatched
 * key. Every read and write of a document's bundle file goes through
 * this one function, so there is exactly one place this is enforced.
 *
 * Rejects: a `storageKey` containing a path separator, `..`, or an
 * absolute path (it must always be a single safe filename segment); a
 * `file` that doesn't exactly equal the one value `storageKey`
 * deterministically maps to (`documents/<storageKey>.enc` — always true
 * for a manifest this codebase itself wrote); and, as a final backstop,
 * a resolved path that isn't actually inside `bundleDir`.
 */
function safeDocumentBundlePath(bundleDir: string, storageKey: string, file: string): string {
  if (
    storageKey.length === 0 ||
    storageKey.includes('/') ||
    storageKey.includes('\\') ||
    storageKey.includes('..') ||
    path.isAbsolute(storageKey)
  ) {
    throw new Error(
      `Backup manifest contains an unsafe document storageKey: ${JSON.stringify(storageKey)}`,
    );
  }

  const expectedFile = `documents/${storageKey}.enc`;
  if (file !== expectedFile) {
    throw new Error(
      `Backup manifest is inconsistent for document "${storageKey}": file is ${JSON.stringify(file)}, expected ${JSON.stringify(expectedFile)}`,
    );
  }

  const resolvedRoot = path.resolve(bundleDir) + path.sep;
  const resolved = path.resolve(bundleDir, file);
  if (!resolved.startsWith(resolvedRoot)) {
    throw new Error(
      `Backup manifest document file escapes the bundle directory: ${JSON.stringify(file)}`,
    );
  }

  return resolved;
}

/** Recomputes the checksum of every file the manifest describes, as
 * currently stored on disk, and throws immediately on the first mismatch
 * — before any decryption or restore is attempted, and without modifying
 * the bundle. Catches truncated/corrupted/incomplete copies; AES-GCM's
 * own auth tag catches tampering within an individually-intact file. */
export async function verifyBundleChecksums(
  bundleDir: string,
  manifest: BackupManifest,
): Promise<void> {
  const dataBytes = await readFile(path.join(bundleDir, manifest.dataFile.file));
  const dataChecksum = computeChecksum(dataBytes);
  if (dataChecksum !== manifest.dataFile.checksum) {
    throw new Error(
      `Backup is corrupted: ${manifest.dataFile.file} checksum mismatch (expected ${manifest.dataFile.checksum}, got ${dataChecksum})`,
    );
  }

  for (const doc of manifest.documents) {
    const docPath = safeDocumentBundlePath(bundleDir, doc.storageKey, doc.file);
    const bytes = await readFile(docPath);
    const checksum = computeChecksum(bytes);
    if (checksum !== doc.checksum) {
      throw new Error(
        `Backup is corrupted: ${doc.file} (${doc.storageKey}) checksum mismatch (expected ${doc.checksum}, got ${checksum})`,
      );
    }
  }
}

export async function writeEncryptedData(
  bundleDir: string,
  data: ExportedData,
): Promise<BackupManifest['dataFile']> {
  const json = JSON.stringify(data);
  const encrypted = encryptBuffer(Buffer.from(json, 'utf-8'));
  await writeFile(path.join(bundleDir, 'data.enc'), encrypted);
  return { file: 'data.enc', checksum: computeChecksum(encrypted) };
}

export async function readEncryptedData(bundleDir: string): Promise<ExportedData> {
  const encrypted = await readFile(path.join(bundleDir, 'data.enc'));
  const decrypted = decryptBuffer(encrypted);
  return JSON.parse(decrypted.toString('utf-8')) as ExportedData;
}

/** Encrypts every file currently under `sourceDir` (the live Documents
 * Vault) into `bundleDir/documents/<storageKey>.enc`, one file per source
 * file — no archive/tar format, so no new dependency. Returns the
 * manifest entries to record. */
export async function encryptDocumentsIntoBundle(
  sourceDir: string,
  bundleDir: string,
): Promise<BackupManifest['documents']> {
  const documentsDir = path.join(bundleDir, 'documents');
  await mkdir(documentsDir, { recursive: true });

  let entries: string[];
  try {
    entries = await readdir(sourceDir);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }

  const results: BackupManifest['documents'] = [];
  for (const storageKey of entries) {
    const buffer = await readFile(path.join(sourceDir, storageKey));
    const encrypted = encryptBuffer(buffer);
    const file = `documents/${storageKey}.enc`;
    const docPath = safeDocumentBundlePath(bundleDir, storageKey, file);
    await writeFile(docPath, encrypted);
    results.push({ storageKey, file, checksum: computeChecksum(encrypted) });
  }
  return results;
}

/** Decrypts every document the manifest lists into `targetDir`, restoring
 * each file under its original `storageKey` name. Both the bundle-side
 * read path and the `targetDir`-side write path are only ever built from
 * a `storageKey` that `safeDocumentBundlePath` has already validated. */
export async function decryptDocumentsFromBundle(
  bundleDir: string,
  manifest: BackupManifest,
  targetDir: string,
): Promise<void> {
  await mkdir(targetDir, { recursive: true });
  for (const doc of manifest.documents) {
    const docPath = safeDocumentBundlePath(bundleDir, doc.storageKey, doc.file);
    const encrypted = await readFile(docPath);
    const decrypted = decryptBuffer(encrypted);
    await writeFile(path.join(targetDir, doc.storageKey), decrypted);
  }
}
