import { TABLE_RESTORE_ORDER, type ExportedData } from '../../lib/backup.js';
import type { DataExport, DataExportFormat } from './types.js';

/**
 * FR-204 — a full data export in a documented open format.
 *
 * ── Built BESIDE `lib/backup.ts`, on top of its primitives ─────────────
 *
 * The Backup Engine is already a true full-table export, and this reuses
 * its table list and its value encoding rather than writing a second one.
 * A second table list is the failure this decision is avoiding: a
 * migration adds a table, someone updates the backup's list, and the data
 * export silently starts omitting it — with nothing to notice, because
 * "no rows" and "table not exported" look identical in a JSON object.
 *
 * What is different, and why it is a separate thing rather than a flag on
 * the backup:
 *
 *   - **Audience.** A backup exists so this system can be rebuilt; a data
 *     export exists so the founder can LEAVE, taking their records to
 *     software that has never heard of this one. FR-204's whole point is
 *     that the format outlives the application, which is why the format is
 *     documented IN the payload rather than in a comment in the server.
 *   - **Encryption.** A backup is AES-encrypted at rest and CLI-only. An
 *     export the founder is meant to open must not be, and shipping the
 *     encrypted bundle over HTTP with the key alongside it would be
 *     encryption in name only.
 *   - **Credentials.** A backup must round-trip password hashes and TOTP
 *     secrets or a restore produces a system nobody can log into. An
 *     export must not carry them: it is downloaded, mailed, and left in a
 *     Downloads folder, and none of those is a place for an Argon2 hash or
 *     an encrypted TOTP secret. See `REDACTED_COLUMNS` below.
 *
 * ── It computes nothing ────────────────────────────────────────────────
 *
 * Every row here is a database row. No balance is derived, no total is
 * taken, nothing is interpreted. A figure computed in a data export would
 * be a figure with no owner — the reports own every figure this system
 * states, and an export that produced its own would be asserting something
 * no service stands behind.
 */

const FORMAT_VERSION = 1;

/**
 * Tables left out entirely, with the reason. Named here rather than
 * quietly filtered, and repeated into the payload's own format block, so a
 * reader can tell a table that is empty from a table that was withheld.
 */
const EXCLUDED_TABLES: Record<string, string> = {
  refresh_tokens:
    'Session material. Every column is either a token hash or the lifetime of one; none of it ' +
    'is a business record, and all of it is a credential. Signing out everywhere revokes these ' +
    'rows anyway, so nothing here would still be true by the time anyone read it.',
};

/**
 * Columns blanked within a table that is otherwise included, with the
 * reason. Blanked to `null` rather than dropped, so the column still
 * appears and a reader can see that it exists and was withheld — a missing
 * key would read as a schema difference.
 */
const REDACTED_COLUMNS: Record<string, Record<string, string>> = {
  founders: {
    password_hash:
      'An Argon2id password hash. Exporting it puts an offline-crackable credential in a file ' +
      'that is downloaded, mailed and left in a Downloads folder.',
    mfa_secret_encrypted:
      'The encrypted TOTP secret. Recoverable by design — the raw secret has to be readable to ' +
      'verify a six-digit code — so it is a live second factor, not a hash.',
  },
};

const VALUE_ENCODING =
  'Values are ordinary JSON, with three exceptions that JSON cannot hold without losing ' +
  'something. Each is written as an object {"__t": <type>, "v": <string>}: "decimal" for exact ' +
  'money (never a JSON number — a NUMERIC(18,2) through a JavaScript float is the one thing ' +
  'this system will not do), "date" for an ISO 8601 timestamp, and "bigint" for a 64-bit ' +
  'integer. Everything else — strings, booleans, nulls, nested JSON columns — is itself.';

const TABLE_ORDER_NOTE =
  'Tables are listed in dependency order: every foreign key a table holds points at a table ' +
  'already listed before it. Loading them in this order into a fresh database never hits a ' +
  'missing reference. Rows within journal_entries and documents are ordered by creation time ' +
  'for the same reason — both have a nullable self-reference.';

const DESCRIPTION =
  'Every business record this system holds, one array per database table, in dependency order. ' +
  'Nothing here is derived: these are the stored rows, not a report. Balances, totals and ' +
  'statements are not included and are not meant to be — every one of them is computed from ' +
  'these rows at read time and never stored, so recomputing them from this file reproduces ' +
  'them exactly.';

const REDACTION_NOTE =
  'Nothing financial is withheld. What is withheld is authentication material, named above ' +
  'column by column, because this file is downloaded rather than held in the database — and a ' +
  'password hash in a Downloads folder is a credential in a Downloads folder.';

export function dataExportFormat(): DataExportFormat {
  return {
    name: 'nimikh-books-data-export',
    version: FORMAT_VERSION,
    description: DESCRIPTION,
    valueEncoding: VALUE_ENCODING,
    tableOrder: TABLE_RESTORE_ORDER.filter((table) => !(table in EXCLUDED_TABLES)),
    tableOrderNote: TABLE_ORDER_NOTE,
    excludedTables: EXCLUDED_TABLES,
    redactedColumns: Object.fromEntries(
      Object.entries(REDACTED_COLUMNS).flatMap(([table, columns]) =>
        Object.entries(columns).map(([column, reason]) => [`${table}.${column}`, reason]),
      ),
    ),
    redactionNote: REDACTION_NOTE,
  };
}

/** Drops the excluded tables and blanks the redacted columns. Pure — it
 * takes the exported rows and returns a narrower copy, so the same
 * function is what a test asserts against. */
export function redact(data: ExportedData): ExportedData {
  const result: ExportedData = {};
  for (const [table, rows] of Object.entries(data)) {
    if (table in EXCLUDED_TABLES) continue;
    const redactedColumns = REDACTED_COLUMNS[table];
    result[table] = redactedColumns
      ? rows.map((row) => {
          const copy = { ...row };
          for (const column of Object.keys(redactedColumns)) {
            // Only where the column is actually present: blanking a key
            // that does not exist would invent a column in the output.
            if (column in copy) copy[column] = null;
          }
          return copy;
        })
      : rows;
  }
  return result;
}

export function buildDataExport(data: ExportedData, generatedAt: Date): DataExport {
  const tables = redact(data);
  return {
    format: dataExportFormat(),
    generatedAt,
    // Stated per table so a reader can tell an empty table from a dropped
    // one without counting an array themselves — the same reason the
    // backup manifest carries counts.
    rowCounts: Object.fromEntries(
      Object.entries(tables).map(([table, rows]) => [table, rows.length]),
    ),
    tables,
  };
}
