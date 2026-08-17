import type {
  ImportCatalogDto,
  ImportColumnDto,
  ImportIssueDto,
  ImportMappingPreviewDto,
  ImportPlanDto,
  ImportPlannedRowDto,
  ImportResultDto,
} from '@nfos/shared';
import { HANDLERS } from '../services/import-service/kinds/index.js';
import {
  IMPORT_KINDS,
  UNSUPPORTED_KINDS,
  type ColumnMappingPreview,
  type ColumnSpec,
  type ImportKind,
  type ImportPlan,
  type ImportResult,
  type PlannedRow,
  type RowIssue,
} from '../services/import-service/types.js';

export type { ImportCatalogDto, ImportMappingPreviewDto, ImportPlanDto, ImportResultDto };

/**
 * Every string here is already in the reader's language when it leaves the
 * service — the mapper adds no copy of its own. The one exception is
 * `KIND_LABEL` below, which names the kinds for a picker that exists only
 * on the client; the service has no screen to name them for.
 */

function toColumnDto(column: ColumnSpec): ImportColumnDto {
  // `aliases` is deliberately NOT sent. It is auto-detection's working —
  // twenty spellings of "account code" — and a mapping screen that listed
  // them would be showing the user the importer's internals instead of
  // their own file's headers, which are what they have to choose between.
  return { field: column.field, label: column.label, required: column.required };
}

function toIssueDto(issue: RowIssue): ImportIssueDto {
  return {
    rowNumber: issue.rowNumber,
    severity: issue.severity,
    field: issue.field,
    message: issue.message,
  };
}

function toPlannedRowDto(row: PlannedRow): ImportPlannedRowDto {
  return {
    rowNumber: row.rowNumber,
    action: row.action,
    summary: row.summary,
    values: { ...row.values },
  };
}

export function toImportMappingPreviewDto(preview: ColumnMappingPreview): ImportMappingPreviewDto {
  return {
    kind: preview.kind,
    fileHeaders: [...preview.fileHeaders],
    columns: preview.columns.map(toColumnDto),
    detected: { ...preview.detected },
    unmatchedRequired: [...preview.unmatchedRequired],
    unusedHeaders: [...preview.unusedHeaders],
    sampleRows: preview.sampleRows.map((row) => ({ ...row })),
    rowCount: preview.rowCount,
  };
}

export function toImportPlanDto(plan: ImportPlan): ImportPlanDto {
  return {
    kind: plan.kind,
    contentHash: plan.contentHash,
    fileName: plan.fileName,
    mapping: { ...plan.mapping },
    rowCount: plan.rowCount,
    rows: plan.rows.map(toPlannedRowDto),
    issues: plan.issues.map(toIssueDto),
    errorCount: plan.errorCount,
    warningCount: plan.warningCount,
    blocked: plan.blocked,
    verdict: plan.verdict,
  };
}

export function toImportResultDto(result: ImportResult): ImportResultDto {
  return {
    ...toImportPlanDto(result),
    importRunId: result.importRunId,
    createdCount: result.createdCount,
    journalEntryIds: [...result.journalEntryIds],
  };
}

/** The kinds, in the reader's language. Simple-mode wording throughout —
 * "categories" rather than "chart of accounts", which is a Tier 1 surface
 * and would put a banned phrase on a screen both modes reach. */
const KIND_LABEL: Record<ImportKind, string> = {
  CHART_OF_ACCOUNTS: 'Categories',
  CLIENTS: 'Customers',
  VENDORS: 'Suppliers',
  OPENING_BALANCES: 'What you started with',
  TRANSACTIONS: 'Past transactions',
};

export function toImportCatalogDto(): ImportCatalogDto {
  return {
    kinds: IMPORT_KINDS.map((kind) => {
      const handler = HANDLERS[kind];
      return {
        kind,
        label: KIND_LABEL[kind],
        description: handler.description,
        columns: handler.columns.map(toColumnDto),
      };
    }),
    unsupported: UNSUPPORTED_KINDS.map((entry) => ({ ...entry })),
  };
}
