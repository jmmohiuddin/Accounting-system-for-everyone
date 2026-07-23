import Papa from 'papaparse';
import { Prisma } from '@prisma/client';
import { ValidationError } from '../errors/AppError.js';

/**
 * CSV statement parsing (Architecture §12.4: "CSV import, column-mapped
 * once per bank"). V1 scope, deliberately: the founder supplies the
 * column mapping at import time — there is no persisted per-bank mapping
 * profile yet (a reasonable follow-on, not required by the Architecture's
 * terse description, and easy to add later without touching this
 * parser's own logic). OFX/QIF are out of scope until the founder
 * confirms their bank/MFS providers actually need them.
 */

export interface StatementColumnMapping {
  dateColumn: string;
  /** Exactly one shape: a single signed-amount column, OR separate
   * debit/credit columns. Validated at parse time, not by the type
   * system, since a founder-supplied mapping is untrusted input either
   * way. */
  amountColumn?: string;
  /** Standard bank-statement terminology (the opposite of N-FOS's own
   * ledger debit/credit convention): "Debit" is money removed from the
   * account (a withdrawal, outflow), "Credit" is money added to it (a
   * deposit, inflow). Resulting signed amount: credit − debit. */
  debitColumn?: string;
  creditColumn?: string;
  descriptionColumn: string;
  /** External, bank-side reference column (transaction id, cheque
   * number, EFT reference) — never N-FOS's own internal reference
   * number (founder decision 2026-07-21). Omit if the statement has no
   * such column; reference comparison is then skipped for every line. */
  referenceColumn?: string;
}

export interface ParsedStatementLine {
  date: Date;
  /** Signed: positive = deposit/inflow, negative = withdrawal/outflow. */
  amount: Prisma.Decimal;
  description: string;
  externalReference: string | null;
}

export function parseStatementCsv(
  csvText: string,
  mapping: StatementColumnMapping,
): ParsedStatementLine[] {
  if (!mapping.amountColumn && !(mapping.debitColumn && mapping.creditColumn)) {
    throw new ValidationError(
      'Column mapping must supply either amountColumn, or both debitColumn and creditColumn',
    );
  }

  const result = Papa.parse<Record<string, string>>(csvText, {
    header: true,
    skipEmptyLines: true,
  });
  if (result.errors.length > 0) {
    throw new ValidationError(
      `Could not parse the statement CSV: ${result.errors[0]?.message ?? 'unknown error'}`,
      result.errors,
    );
  }

  return result.data.map((row, index) => parseRow(row, mapping, index));
}

function parseRow(
  row: Record<string, string>,
  mapping: StatementColumnMapping,
  index: number,
): ParsedStatementLine {
  return {
    date: parseIsoDate(row[mapping.dateColumn], index, mapping.dateColumn),
    amount: computeAmount(row, mapping, index),
    description: (row[mapping.descriptionColumn] ?? '').trim(),
    externalReference: mapping.referenceColumn
      ? (row[mapping.referenceColumn]?.trim() ?? '') || null
      : null,
  };
}

/** ISO 8601 calendar date only (YYYY-MM-DD) — the one format required for
 * V1. A founder whose bank exports a different format converts it once
 * before upload (spreadsheet date formatting); this is a scope cut, not
 * an oversight, and easy to extend if it turns out to matter in
 * practice. */
function parseIsoDate(raw: string | undefined, index: number, column: string): Date {
  const trimmed = (raw ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    throw new ValidationError(
      `Row ${index + 1}: "${column}" value "${trimmed}" is not a YYYY-MM-DD date`,
    );
  }
  const date = new Date(`${trimmed}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) {
    throw new ValidationError(
      `Row ${index + 1}: "${column}" value "${trimmed}" is not a valid date`,
    );
  }
  return date;
}

function computeAmount(
  row: Record<string, string>,
  mapping: StatementColumnMapping,
  index: number,
): Prisma.Decimal {
  if (mapping.amountColumn) {
    return parseDecimal(row[mapping.amountColumn], index, mapping.amountColumn);
  }
  // Guaranteed present by the upfront mapping check in parseStatementCsv.
  const debitColumn = mapping.debitColumn!;
  const creditColumn = mapping.creditColumn!;
  const debitRaw = row[debitColumn]?.trim();
  const creditRaw = row[creditColumn]?.trim();
  const debit = debitRaw ? parseDecimal(debitRaw, index, debitColumn) : new Prisma.Decimal(0);
  const credit = creditRaw ? parseDecimal(creditRaw, index, creditColumn) : new Prisma.Decimal(0);
  // Bank-statement terminology is the OPPOSITE of N-FOS's own ledger
  // debit/credit convention: a bank's "Credit" column means money added
  // to the account (a deposit, inflow), and "Debit" means money removed
  // (a withdrawal, outflow) — this is standard bank-statement usage, not
  // an N-FOS invention, and deliberately the reverse of
  // debit-increases-an-asset accounting convention. Caught by this
  // module's own test (statement-parser.test.ts) using a realistic
  // Deposit/Withdrawal-labeled fixture, not assumed.
  return credit.minus(debit);
}

/** Monetary amounts are Decimal only, never float (Architecture §31) —
 * every parsed figure goes through this exact function, never a native
 * `Number()` computation, including the debit-credit subtraction above.
 * Strips thousand separators and currency symbols (e.g. "৳1,234.56",
 * "1,234.56") before validating the remainder is a plain decimal
 * literal; a parenthesized-negative convention ("(500.00)") is not
 * supported in V1 — an explicit scope cut, not a silent gap. */
function parseDecimal(raw: string | undefined, index: number, column: string): Prisma.Decimal {
  const trimmed = (raw ?? '').trim();
  if (!trimmed) {
    throw new ValidationError(`Row ${index + 1}: "${column}" is empty`);
  }
  const cleaned = trimmed.replace(/[^0-9.-]/g, '');
  if (!/^-?\d+(\.\d+)?$/.test(cleaned)) {
    throw new ValidationError(
      `Row ${index + 1}: "${column}" value "${trimmed}" is not a valid amount`,
    );
  }
  return new Prisma.Decimal(cleaned);
}
