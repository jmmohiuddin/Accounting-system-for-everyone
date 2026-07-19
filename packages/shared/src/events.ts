import type { JournalEntryType, MoneyAccountType } from './enums.js';

/**
 * The wire-level event catalog — mirrors apps/api/src/events/catalog.ts's
 * `EventPayloadMap` exactly (using this package's plain-string enum types
 * instead of `@prisma/client`'s, for the same reason as every DTO here).
 * apps/api's catalog is the source of truth for event SEMANTICS (when
 * each fires, what it means); this file exists so the frontend's realtime
 * layer can type-check its event-type -> invalidation mapping against the
 * same set of event names instead of hand-typing a second list that could
 * silently drift out of sync.
 */

export interface JournalPostedPayload {
  entryId: string;
  referenceNumber: string;
  entryType: JournalEntryType;
  createdByFounderId: string;
}

export interface JournalReversedPayload {
  originalEntryId: string;
  reversalEntryId: string;
  allocationReversalEntryId: string | null;
  createdByFounderId: string;
}

export interface MoneyAccountCreatedPayload {
  moneyAccountId: string;
  name: string;
  moneyAccountType: MoneyAccountType;
}

export interface MoneyAccountArchivedPayload {
  moneyAccountId: string;
}

export interface MoneyAccountRenamedPayload {
  moneyAccountId: string;
  name: string;
}

export interface FounderUpdatedPayload {
  founderId: string;
  change: 'password-set';
}

export interface EquityChangedPayload {
  founderIds: string[];
  entryId: string;
}

export interface ReferenceNumberAssignedPayload {
  entryId: string;
  referenceNumber: string;
}

export interface DashboardChangedPayload {
  cause: string;
}

export interface TimelineChangedPayload {
  cause: string;
}

export interface ReportGeneratedPayload {
  reportType: 'trial-balance' | 'founder-equity-statement';
}

export interface TagCreatedPayload {
  tagId: string;
  name: string;
}

export interface TagRenamedPayload {
  tagId: string;
  name: string;
}

export interface TagArchivedPayload {
  tagId: string;
}

export interface TagAttachedPayload {
  entityTagId: string;
  tagId: string;
  entityType: string;
  entityId: string;
}

export interface TagDetachedPayload {
  entityTagId: string;
  tagId: string;
  entityType: string;
  entityId: string;
}

export interface EventPayloadMap {
  'journal.posted': JournalPostedPayload;
  'journal.reversed': JournalReversedPayload;
  'money-account.created': MoneyAccountCreatedPayload;
  'money-account.archived': MoneyAccountArchivedPayload;
  'money-account.renamed': MoneyAccountRenamedPayload;
  'founder.updated': FounderUpdatedPayload;
  'equity.changed': EquityChangedPayload;
  'reference-number.assigned': ReferenceNumberAssignedPayload;
  'dashboard.changed': DashboardChangedPayload;
  'timeline.changed': TimelineChangedPayload;
  'report.generated': ReportGeneratedPayload;
  'tag.created': TagCreatedPayload;
  'tag.renamed': TagRenamedPayload;
  'tag.archived': TagArchivedPayload;
  'tag.attached': TagAttachedPayload;
  'tag.detached': TagDetachedPayload;
}

export type EventType = keyof EventPayloadMap;

export interface DomainEventDto<T extends EventType = EventType> {
  eventId: string;
  eventType: T;
  occurredAt: string;
  requestId: string | null;
  correlationId: string | null;
  payload: EventPayloadMap[T];
  metadata: Record<string, unknown>;
}
