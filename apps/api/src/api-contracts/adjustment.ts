import type {
  AdjustmentItemType,
  AdjustmentSchedule,
  AdjustmentStatus,
  DeferredRevenueItem,
  PrepaidItem,
} from '@prisma/client';
import type {
  AdjustmentProposal,
  DeferredRevenueItemWithSchedule,
  PostAdjustmentResult,
  PrepaidItemWithSchedule,
} from '../services/adjustment-service/types.js';
import { toIsoString, toMoneyString } from './common.js';

/**
 * Wire contracts for the Adjustment Engine (M14).
 *
 * Defined here rather than in `@nfos/shared` because no frontend consumes
 * them yet — when one does, these interfaces move there unchanged and this
 * file keeps only its mappers, exactly the split `common.ts` describes.
 *
 * Every monetary value is a fixed 2-decimal-place STRING, never a JSON
 * number (Architecture §31) — an amount that survived NUMERIC(18,2) and
 * Prisma.Decimal all the way to here must not acquire float risk in the
 * last three metres.
 */

export interface AdjustmentScheduleDto {
  id: string;
  itemType: AdjustmentItemType;
  itemId: string;
  periodNumber: number;
  periodStart: string;
  periodEnd: string;
  amount: string;
  status: AdjustmentStatus;
  journalEntryId: string | null;
  postedAt: string | null;
  createdAt: string;
}

export interface PrepaidItemDto {
  id: string;
  description: string;
  totalAmount: string;
  coverageStart: string;
  coverageEnd: string;
  periodCount: number;
  prepaidAccountId: string;
  expenseAccountId: string;
  sourceJournalEntryId: string | null;
  createdByFounderId: string;
  archivedAt: string | null;
  createdAt: string;
}

export interface DeferredRevenueItemDto {
  id: string;
  description: string;
  totalAmount: string;
  coverageStart: string;
  coverageEnd: string;
  periodCount: number;
  deferredAccountId: string;
  revenueAccountId: string;
  clientId: string | null;
  sourceJournalEntryId: string | null;
  createdByFounderId: string;
  archivedAt: string | null;
  createdAt: string;
}

export interface PrepaidItemWithScheduleDto {
  item: PrepaidItemDto;
  schedule: AdjustmentScheduleDto[];
  sourceJournalEntryId: string;
  sourceReferenceNumber: string;
}

export interface DeferredRevenueItemWithScheduleDto {
  item: DeferredRevenueItemDto;
  schedule: AdjustmentScheduleDto[];
  sourceJournalEntryId: string;
  sourceReferenceNumber: string;
}

export interface ProposedEntryLineDto {
  accountId: string;
  accountCode: string;
  accountName: string;
  amount: string;
}

export interface AdjustmentProposalDto {
  scheduleId: string;
  itemType: AdjustmentItemType;
  itemId: string;
  description: string;
  periodNumber: number;
  periodStart: string;
  periodEnd: string;
  amount: string;
  debit: ProposedEntryLineDto;
  credit: ProposedEntryLineDto;
  /** FR-135 — one plain sentence about what would be wrong about the
   * period's statements without this entry. */
  explanation: string;
}

export interface PostedAdjustmentDto {
  schedule: AdjustmentScheduleDto;
  journalEntryId: string;
  referenceNumber: string;
  /** True when the row had already posted and this call returned that
   * first entry rather than making a second one (TR-JOB-01). Surfaced on
   * the wire deliberately: a client re-submitting must be able to tell
   * "already done" from "just done". */
  alreadyPosted: boolean;
}

export interface AdjustingJournalEntryDto {
  journalEntryId: string;
  referenceNumber: string;
  entryDate: string;
  isAdjusting: boolean;
}

export function toAdjustmentScheduleDto(row: AdjustmentSchedule): AdjustmentScheduleDto {
  return {
    id: row.id,
    itemType: row.itemType,
    itemId: row.itemId,
    periodNumber: row.periodNumber,
    periodStart: toIsoString(row.periodStart),
    periodEnd: toIsoString(row.periodEnd),
    amount: toMoneyString(row.amount),
    status: row.status,
    journalEntryId: row.journalEntryId,
    postedAt: row.postedAt ? toIsoString(row.postedAt) : null,
    createdAt: toIsoString(row.createdAt),
  };
}

export function toPrepaidItemDto(item: PrepaidItem): PrepaidItemDto {
  return {
    id: item.id,
    description: item.description,
    totalAmount: toMoneyString(item.totalAmount),
    coverageStart: toIsoString(item.coverageStart),
    coverageEnd: toIsoString(item.coverageEnd),
    periodCount: item.periodCount,
    prepaidAccountId: item.prepaidAccountId,
    expenseAccountId: item.expenseAccountId,
    sourceJournalEntryId: item.sourceJournalEntryId,
    createdByFounderId: item.createdByFounderId,
    archivedAt: item.archivedAt ? toIsoString(item.archivedAt) : null,
    createdAt: toIsoString(item.createdAt),
  };
}

export function toDeferredRevenueItemDto(item: DeferredRevenueItem): DeferredRevenueItemDto {
  return {
    id: item.id,
    description: item.description,
    totalAmount: toMoneyString(item.totalAmount),
    coverageStart: toIsoString(item.coverageStart),
    coverageEnd: toIsoString(item.coverageEnd),
    periodCount: item.periodCount,
    deferredAccountId: item.deferredAccountId,
    revenueAccountId: item.revenueAccountId,
    clientId: item.clientId,
    sourceJournalEntryId: item.sourceJournalEntryId,
    createdByFounderId: item.createdByFounderId,
    archivedAt: item.archivedAt ? toIsoString(item.archivedAt) : null,
    createdAt: toIsoString(item.createdAt),
  };
}

export function toPrepaidItemWithScheduleDto(
  result: PrepaidItemWithSchedule,
): PrepaidItemWithScheduleDto {
  return {
    item: toPrepaidItemDto(result.item),
    schedule: result.schedule.map(toAdjustmentScheduleDto),
    sourceJournalEntryId: result.sourceEntry.id,
    sourceReferenceNumber: result.sourceEntry.referenceNumber,
  };
}

export function toDeferredRevenueItemWithScheduleDto(
  result: DeferredRevenueItemWithSchedule,
): DeferredRevenueItemWithScheduleDto {
  return {
    item: toDeferredRevenueItemDto(result.item),
    schedule: result.schedule.map(toAdjustmentScheduleDto),
    sourceJournalEntryId: result.sourceEntry.id,
    sourceReferenceNumber: result.sourceEntry.referenceNumber,
  };
}

export function toAdjustmentProposalDto(proposal: AdjustmentProposal): AdjustmentProposalDto {
  return {
    scheduleId: proposal.scheduleId,
    itemType: proposal.itemType,
    itemId: proposal.itemId,
    description: proposal.description,
    periodNumber: proposal.periodNumber,
    periodStart: toIsoString(proposal.periodStart),
    periodEnd: toIsoString(proposal.periodEnd),
    amount: toMoneyString(proposal.amount),
    debit: {
      accountId: proposal.debit.accountId,
      accountCode: proposal.debit.accountCode,
      accountName: proposal.debit.accountName,
      amount: toMoneyString(proposal.debit.amount),
    },
    credit: {
      accountId: proposal.credit.accountId,
      accountCode: proposal.credit.accountCode,
      accountName: proposal.credit.accountName,
      amount: toMoneyString(proposal.credit.amount),
    },
    explanation: proposal.explanation,
  };
}

export function toPostedAdjustmentDto(result: PostAdjustmentResult): PostedAdjustmentDto {
  return {
    schedule: toAdjustmentScheduleDto(result.schedule),
    journalEntryId: result.journalEntry.id,
    referenceNumber: result.journalEntry.referenceNumber,
    alreadyPosted: result.alreadyPosted,
  };
}

export function toAdjustingJournalEntryDto(entry: {
  id: string;
  referenceNumber: string;
  entryDate: Date;
  isAdjusting: boolean;
}): AdjustingJournalEntryDto {
  return {
    journalEntryId: entry.id,
    referenceNumber: entry.referenceNumber,
    entryDate: toIsoString(entry.entryDate),
    isAdjusting: entry.isAdjusting,
  };
}
