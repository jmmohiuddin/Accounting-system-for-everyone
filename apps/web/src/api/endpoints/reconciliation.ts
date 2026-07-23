import type {
  ImportStatementResultDto,
  ReconciliationMatchDto,
  ReconciliationReportDto,
  ReconciliationWorkspaceDto,
  StatementColumnMappingDto,
  StatementImportDto,
  UnknownClassificationDto,
} from '@nfos/shared';
import { request } from '../http.js';
import { apiUpload } from '../upload.js';

/** Bank Reconciliation Engine (Architecture §12, founder decisions
 * 2026-07-21). `importStatement` is the one caller of `apiUpload` in this
 * app — its first real consumer. */

export interface ImportStatementParams {
  moneyAccountId: string;
  /** YYYY-MM-DD */
  periodStart: string;
  periodEnd: string;
  openingBalance: string;
  closingBalance: string;
  columnMapping: StatementColumnMappingDto;
  file: File;
}

export function importStatement(params: ImportStatementParams): Promise<ImportStatementResultDto> {
  const formData = new FormData();
  formData.set('moneyAccountId', params.moneyAccountId);
  formData.set('periodStart', params.periodStart);
  formData.set('periodEnd', params.periodEnd);
  formData.set('openingBalance', params.openingBalance);
  formData.set('closingBalance', params.closingBalance);
  formData.set('columnMapping', JSON.stringify(params.columnMapping));
  formData.set('file', params.file, params.file.name);
  return apiUpload<ImportStatementResultDto>('/reconciliation/statement-imports', formData);
}

export function listForMoneyAccount(moneyAccountId: string): Promise<StatementImportDto[]> {
  return request<StatementImportDto[]>(
    `/reconciliation/money-accounts/${moneyAccountId}/statement-imports`,
  );
}

export function getWorkspace(statementImportId: string): Promise<ReconciliationWorkspaceDto> {
  return request<ReconciliationWorkspaceDto>(
    `/reconciliation/statement-imports/${statementImportId}`,
  );
}

export function getReport(statementImportId: string): Promise<ReconciliationReportDto | null> {
  return request<ReconciliationReportDto | null>(
    `/reconciliation/statement-imports/${statementImportId}/report`,
  );
}

export function completeReconciliation(
  statementImportId: string,
): Promise<ReconciliationReportDto> {
  return request<ReconciliationReportDto>(
    `/reconciliation/statement-imports/${statementImportId}/complete`,
    { method: 'POST' },
  );
}

export function reopenReconciliation(
  statementImportId: string,
): Promise<{ id: string; status: 'IN_PROGRESS' }> {
  return request(`/reconciliation/statement-imports/${statementImportId}/reopen`, {
    method: 'POST',
  });
}

export function confirmAmbiguousMatch(matchId: string): Promise<ReconciliationMatchDto> {
  return request<ReconciliationMatchDto>(`/reconciliation/matches/${matchId}/confirm`, {
    method: 'POST',
  });
}

export function resolveDuplicate(matchId: string): Promise<ReconciliationMatchDto> {
  return request<ReconciliationMatchDto>(`/reconciliation/matches/${matchId}/resolve-duplicate`, {
    method: 'POST',
  });
}

export function investigateAnomaly(
  matchId: string,
  notes: string,
): Promise<ReconciliationMatchDto[]> {
  return request<ReconciliationMatchDto[]>(`/reconciliation/matches/${matchId}/investigate`, {
    method: 'POST',
    body: { notes },
  });
}

export function acceptCorrection(matchId: string): Promise<ReconciliationMatchDto> {
  return request<ReconciliationMatchDto>(`/reconciliation/matches/${matchId}/accept-correction`, {
    method: 'POST',
  });
}

export function classifyUnknown(
  matchId: string,
  classification: UnknownClassificationDto,
): Promise<ReconciliationMatchDto> {
  return request<ReconciliationMatchDto>(`/reconciliation/matches/${matchId}/classify`, {
    method: 'POST',
    body: classification,
  });
}
