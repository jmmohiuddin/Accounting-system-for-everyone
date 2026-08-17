// ─────────────────────────────────────────────────────────────────────────
// CSV import (FR-200, PRD §33)
//
// "CSV with header auto-detection, column mapping preview, validation with
// per-row errors, and dry-run before commit", under one design constraint:
// "import must be forgiving and must never half-commit."
//
// Every string on these shapes is written by the server (A6). The client
// picks a file, shows what the server says about it, and presses a button;
// it validates nothing, counts nothing, and phrases no error of its own —
// which is what stops the screen and the importer disagreeing about whether
// a file is importable.
// ─────────────────────────────────────────────────────────────────────────

export type ImportKindDto =
  'CHART_OF_ACCOUNTS' | 'CLIENTS' | 'VENDORS' | 'OPENING_BALANCES' | 'TRANSACTIONS';

/** A kind FR-200 names that this build cannot import, with the reason.
 * Sent rather than omitted: a founder looking for "products" needs to be
 * told why it is not there, not left to conclude the feature is broken. */
export interface UnsupportedImportKindDto {
  kind: string;
  reason: string;
}

export interface ImportColumnDto {
  field: string;
  label: string;
  required: boolean;
}

export type ImportMappingDto = Record<string, string | null>;

/** FR-200's mapping preview. A read — it writes nothing and validates no
 * business rule, so it is safe on a file the user has not committed to. */
export interface ImportMappingPreviewDto {
  kind: ImportKindDto;
  /** Every header in the file, in file order. */
  fileHeaders: string[];
  columns: ImportColumnDto[];
  /** What auto-detection guessed. The user may correct any of it. */
  detected: ImportMappingDto;
  /** Required columns nothing was found for — the boxes the user has to
   * fill in before a dry-run can run. */
  unmatchedRequired: string[];
  /** Headers no column claimed. Extra columns are ignored, not rejected;
   * they are listed so a user can see one they expected to be used is not. */
  unusedHeaders: string[];
  /** The first rows AS THE MAPPING READS THEM — a mapping is far easier to
   * check against data than against its own field names. */
  sampleRows: Record<string, string>[];
  rowCount: number;
}

export type ImportIssueSeverityDto = 'ERROR' | 'WARNING';

/**
 * One finding about one row.
 *
 * `rowNumber` counts the header as row 1, so it matches what the user sees
 * in their spreadsheet — the only numbering that helps them find the row.
 *
 * ERROR blocks the whole file. WARNING does not: §33 requires the importer
 * to be forgiving, and a malformed optional phone number must not stop two
 * hundred good rows.
 */
export interface ImportIssueDto {
  rowNumber: number;
  severity: ImportIssueSeverityDto;
  field: string | null;
  message: string;
}

export interface ImportPlannedRowDto {
  rowNumber: number;
  action: 'CREATE' | 'SKIP';
  summary: string;
  values: Record<string, string>;
}

/** FR-200's dry-run: the whole file validated, nothing written. */
export interface ImportPlanDto {
  kind: ImportKindDto;
  /** SHA-256 of the file's bytes, recorded with the import (§33). */
  contentHash: string;
  fileName: string;
  mapping: ImportMappingDto;
  rowCount: number;
  rows: ImportPlannedRowDto[];
  issues: ImportIssueDto[];
  errorCount: number;
  warningCount: number;
  /** True when anything is an ERROR. A blocked file is refused ENTIRELY —
   * there is no "import the good rows" mode, deliberately. */
  blocked: boolean;
  /** What will happen, in a sentence, written by the server. */
  verdict: string;
}

export interface ImportResultDto extends ImportPlanDto {
  importRunId: string;
  createdCount: number;
  /** Every entry the import posted. All of them carry `importRunId` as
   * their source id, which is what makes the import reversible as a unit. */
  journalEntryIds: string[];
}

/** What the import screen needs to offer the choice, before a file exists. */
export interface ImportCatalogDto {
  kinds: {
    kind: ImportKindDto;
    /** The kind's name in the reader's language. */
    label: string;
    description: string;
    columns: ImportColumnDto[];
  }[];
  unsupported: UnsupportedImportKindDto[];
}
