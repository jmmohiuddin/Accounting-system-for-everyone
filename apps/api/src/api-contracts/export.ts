import type {
  AccountantPackDto,
  AccountantPackManifestDto,
  DataExportDto,
  DataExportFormatDto,
  PackDocumentDto,
  PackMemberDto,
  PackTieOutDto,
} from '@nfos/shared';
import type {
  AccountantPack,
  AccountantPackManifest,
  DataExport,
  PackDocument,
  PackMember,
  PackTieOut,
} from '../services/export-service/types.js';
import { toIsoString } from './common.js';

export type {
  AccountantPackDto,
  AccountantPackManifestDto,
  DataExportDto,
  DataExportFormatDto,
  PackDocumentDto,
  PackMemberDto,
  PackTieOutDto,
};

function toPackDocumentDto(document: PackDocument): PackDocumentDto {
  return {
    id: document.id,
    title: document.title,
    filename: document.filename,
    coverage: document.coverage,
    headers: document.headers,
    rows: document.rows,
  };
}

function toPackMemberDto(member: PackMember): PackMemberDto {
  return {
    id: member.id,
    title: member.title,
    status: member.status,
    filename: member.filename,
    rowCount: member.rowCount,
    coverage: member.coverage,
    reason: member.reason,
    caveats: member.caveats,
  };
}

function toPackTieOutDto(tieOut: PackTieOut): PackTieOutDto {
  return { label: tieOut.label, agrees: tieOut.agrees, verdict: tieOut.verdict };
}

function toManifestDto(manifest: AccountantPackManifest): AccountantPackManifestDto {
  return {
    packVersion: manifest.packVersion,
    generatedAt: toIsoString(manifest.generatedAt),
    periodStart: toIsoString(manifest.periodStart),
    periodEnd: toIsoString(manifest.periodEnd),
    basis: manifest.basis,
    basisNote: manifest.basisNote,
    members: manifest.members.map(toPackMemberDto),
    tieOuts: manifest.tieOuts.map(toPackTieOutDto),
    complete: manifest.complete,
    completenessStatement: manifest.completenessStatement,
  };
}

export function toAccountantPackDto(pack: AccountantPack): AccountantPackDto {
  return {
    manifest: toManifestDto(pack.manifest),
    documents: pack.documents.map(toPackDocumentDto),
  };
}

function toDataExportFormatDto(format: DataExport['format']): DataExportFormatDto {
  return {
    name: format.name,
    version: format.version,
    description: format.description,
    valueEncoding: format.valueEncoding,
    tableOrder: format.tableOrder,
    tableOrderNote: format.tableOrderNote,
    excludedTables: format.excludedTables,
    redactedColumns: format.redactedColumns,
    redactionNote: format.redactionNote,
  };
}

export function toDataExportDto(exported: DataExport): DataExportDto {
  return {
    format: toDataExportFormatDto(exported.format),
    generatedAt: toIsoString(exported.generatedAt),
    rowCounts: exported.rowCounts,
    tables: exported.tables,
  };
}
