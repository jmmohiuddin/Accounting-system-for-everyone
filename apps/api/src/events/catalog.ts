import type { JournalEntryType, MoneyAccountType } from '@prisma/client';
import type { DomainEvent } from './domain-event.js';

/**
 * The strongly-typed event catalog — every domain event N-FOS can emit,
 * with its exact payload shape. Adding an event means adding it HERE;
 * the map type below makes the bus, factory, and every subscriber
 * type-check against it automatically.
 *
 * Payload discipline (Development Specification §2.4): identifiers and
 * bare facts only — enough for a client or transport to know WHAT changed
 * and re-fetch it over REST. No balances, no line details, no derived
 * figures; those have exactly one source of truth and it is not an event.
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
  /** Set when BR-26 also reversed a linked allocation sweep atomically. */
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
  change: 'password-set' | 'mfa-enabled' | 'mfa-disabled';
}

export interface EquityChangedPayload {
  /** Founders whose Capital/Profit Share position the entry touched. */
  founderIds: string[];
  entryId: string;
}

export interface ReferenceNumberAssignedPayload {
  entryId: string;
  referenceNumber: string;
}

/** Derived notification: something that feeds the dashboard changed.
 * Emitted by the derived-events subscriber, never by services directly. */
export interface DashboardChangedPayload {
  cause: string;
}

/** Derived notification: the timeline feed changed. Same emission rule. */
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

/** Generic — fires for any entityType/entityId a future module tags,
 * never a per-module event. */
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

/** Distributive: `NfosEvent` (no argument) is a discriminated union over
 * every event type, so a wildcard subscriber can narrow on `eventType`. */
export type NfosEvent<T extends EventType = EventType> = T extends EventType
  ? DomainEvent<T, EventPayloadMap[T]>
  : never;
