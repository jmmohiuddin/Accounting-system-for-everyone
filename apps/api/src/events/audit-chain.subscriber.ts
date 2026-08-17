import { auditTrailService } from '../services/audit-trail-service/audit-trail.service.js';
import type { AuditTrailService } from '../services/audit-trail-service/types.js';
import type { EventBus, Subscription } from './event-bus.js';
import type { EventPayloadMap, EventType, NfosEvent } from './catalog.js';

/**
 * Appends every AUDITED action (Architecture §22 AT-01) to the hash
 * chain (AT-02) as an ordinary event-bus subscriber — the exact
 * extension point `plugins/event-platform.ts` already named in its own
 * comment before this module existed ("WebSocket is ONE subscriber among
 * potential many ... audit streams later"). Same "mapping lives at the
 * subscriber, not the service" split as `derived-events.subscriber.ts`:
 * Audit Trail Service knows how to chain a hash, not which domain events
 * are audit-worthy or how to read a founder id out of each one's payload.
 *
 * Deliberately an ALLOWLIST, not a wildcard subscription — the Event
 * Platform also carries purely-derived UI-invalidation signals
 * (`dashboard.changed`, `timeline.changed`) and byproduct notifications
 * (`reference-number.assigned` duplicates `journal.posted`'s own entryId;
 * `equity.changed` is computed FROM `journal.posted`, not a separate
 * action) that AT-01 was never asking to chain — every entry here is a
 * founder-caused action in its own right.
 *
 * Founder decision 2026-07-20: financial writes must remain independent
 * of audit writes. This subscriber runs POST-COMMIT (same as every other
 * subscriber — the bus never sees an event until the underlying write
 * already succeeded) and the bus's own dispatch loop isolates a
 * subscriber's failure (logs and drops, never rethrows into the
 * publisher) — so a broken audit-chain write can never fail or roll back
 * the financial/business operation that triggered it. The accepted
 * corollary — a crash between that commit and this subscriber's own
 * write leaves one audit row permanently missing — is invisible to the
 * hash chain itself (`sequence` is computed from the chain's current tip
 * inside the write transaction, never a native SEQUENCE, so an attempt
 * that never commits never consumes a number; the next real write just
 * reuses it — see schema.prisma's AuditEvent comment for the full
 * reasoning). This is an honest limit of best-effort delivery: the trail
 * can prove nothing in it was altered, never that nothing was omitted.
 */

const CHAINED_EVENT_TYPES: ReadonlySet<EventType> = new Set<EventType>([
  'journal.posted',
  'journal.reversed',
  'money-account.created',
  'money-account.archived',
  'money-account.renamed',
  'founder.updated',
  'tag.created',
  'tag.renamed',
  'tag.archived',
  'tag.attached',
  'tag.detached',
  'auth.login.succeeded',
  'auth.login.failed',
  'auth.logout',
  'reconciliation.imported',
  'reconciliation.matchResolved',
  'reconciliation.completed',
  'reconciliation.reopened',
  'client.created',
  'client.updated',
  'client.archived',
  'invoice.created',
  'invoice.archived',
  'client.receiptRecorded',
  'vendor.created',
  'vendor.updated',
  'vendor.archived',
  'bill.created',
  'bill.archived',
  'vendor.paymentRecorded',
  'asset.created',
  'asset.updated',
  'asset.archived',
  'asset.disposed',
  'subscription.created',
  'subscription.updated',
  'subscription.archived',
  'subscription.renewalRecorded',
  'deal.created',
  'deal.updated',
  'deal.completed',
  'deal.archived',
  'officeExpense.created',
  'moneyDeposit.created',
  'budget.created',
  'budget.updated',
  'budget.archived',
  'document.uploaded',
  'document.archived',
  // Period Close (M15). AT-01 audits founder-caused actions, and starting,
  // posting, locking and reopening a close are each one in their own right —
  // reopening especially: FR-144 and TR-CLO-02 require the actor AND the
  // reason to be recorded, and this is the path that records them.
  'close.started',
  'close.entriesPosted',
  'close.periodLocked',
  'close.periodReopened',
]);

interface ExtractedEntity {
  entityType: string | null;
  entityId: string | null;
  founderId: string | null;
}

/** Per-event-type "what is this about, and who caused it" mapping. A
 * switch (not a lookup table of generic functions) because each case's
 * payload type differs and TypeScript narrows `event.payload` cleanly
 * this way without fighting a keyed-generic-record type. */
function extractEntity(event: NfosEvent): ExtractedEntity {
  switch (event.eventType) {
    case 'journal.posted': {
      const p = event.payload as EventPayloadMap['journal.posted'];
      return { entityType: 'journal-entry', entityId: p.entryId, founderId: p.createdByFounderId };
    }
    case 'journal.reversed': {
      const p = event.payload as EventPayloadMap['journal.reversed'];
      return {
        entityType: 'journal-entry',
        entityId: p.reversalEntryId,
        founderId: p.createdByFounderId,
      };
    }
    case 'money-account.created': {
      const p = event.payload as EventPayloadMap['money-account.created'];
      // No founder field exists on this payload today (Development
      // Specification §2.4 payload discipline — bare facts only); a real,
      // documented scoping limit, not an oversight. See NfosEvent's own
      // requestId/correlationId for cross-referencing to the HTTP audit
      // log line, which does capture the acting founder.
      return { entityType: 'money-account', entityId: p.moneyAccountId, founderId: null };
    }
    case 'money-account.archived': {
      const p = event.payload as EventPayloadMap['money-account.archived'];
      return { entityType: 'money-account', entityId: p.moneyAccountId, founderId: null };
    }
    case 'money-account.renamed': {
      const p = event.payload as EventPayloadMap['money-account.renamed'];
      return { entityType: 'money-account', entityId: p.moneyAccountId, founderId: null };
    }
    case 'founder.updated': {
      const p = event.payload as EventPayloadMap['founder.updated'];
      return { entityType: 'founder', entityId: p.founderId, founderId: p.founderId };
    }
    case 'tag.created':
    case 'tag.renamed':
    case 'tag.archived': {
      const p = event.payload as EventPayloadMap['tag.created'];
      return { entityType: 'tag', entityId: p.tagId, founderId: null };
    }
    case 'tag.attached':
    case 'tag.detached': {
      const p = event.payload as EventPayloadMap['tag.attached'];
      return { entityType: 'entity-tag', entityId: p.entityTagId, founderId: null };
    }
    case 'auth.login.succeeded': {
      const p = event.payload as EventPayloadMap['auth.login.succeeded'];
      return { entityType: 'founder', entityId: p.founderId, founderId: p.founderId };
    }
    case 'auth.login.failed': {
      const p = event.payload as EventPayloadMap['auth.login.failed'];
      return { entityType: 'founder', entityId: p.founderId, founderId: p.founderId };
    }
    case 'auth.logout': {
      const p = event.payload as EventPayloadMap['auth.logout'];
      return { entityType: 'founder', entityId: p.founderId, founderId: p.founderId };
    }
    case 'reconciliation.imported': {
      const p = event.payload as EventPayloadMap['reconciliation.imported'];
      return {
        entityType: 'statement-import',
        entityId: p.statementImportId,
        founderId: p.importedByFounderId,
      };
    }
    case 'reconciliation.matchResolved': {
      const p = event.payload as EventPayloadMap['reconciliation.matchResolved'];
      return {
        entityType: 'reconciliation-match',
        entityId: p.matchId,
        founderId: p.resolvedByFounderId,
      };
    }
    case 'reconciliation.completed': {
      const p = event.payload as EventPayloadMap['reconciliation.completed'];
      return {
        entityType: 'statement-import',
        entityId: p.statementImportId,
        founderId: p.completedByFounderId,
      };
    }
    case 'reconciliation.reopened': {
      const p = event.payload as EventPayloadMap['reconciliation.reopened'];
      return {
        entityType: 'statement-import',
        entityId: p.statementImportId,
        founderId: p.reopenedByFounderId,
      };
    }
    case 'client.created':
    case 'client.updated': {
      const p = event.payload as EventPayloadMap['client.created'];
      // No founder field exists on this payload today — same documented
      // scoping limit as money-account.created (Client, like Money
      // Account, has no createdByFounderId column).
      return { entityType: 'client', entityId: p.clientId, founderId: null };
    }
    case 'client.archived': {
      const p = event.payload as EventPayloadMap['client.archived'];
      return { entityType: 'client', entityId: p.clientId, founderId: null };
    }
    case 'invoice.created': {
      const p = event.payload as EventPayloadMap['invoice.created'];
      return { entityType: 'invoice', entityId: p.invoiceId, founderId: p.createdByFounderId };
    }
    case 'invoice.archived': {
      const p = event.payload as EventPayloadMap['invoice.archived'];
      return { entityType: 'invoice', entityId: p.invoiceId, founderId: null };
    }
    case 'client.receiptRecorded': {
      const p = event.payload as EventPayloadMap['client.receiptRecorded'];
      return { entityType: 'receipt', entityId: p.receiptId, founderId: p.recordedByFounderId };
    }
    case 'vendor.created':
    case 'vendor.updated': {
      const p = event.payload as EventPayloadMap['vendor.created'];
      // No founder field exists on this payload today — same documented
      // scoping limit as money-account.created/client.created (Vendor
      // has no createdByFounderId column).
      return { entityType: 'vendor', entityId: p.vendorId, founderId: null };
    }
    case 'vendor.archived': {
      const p = event.payload as EventPayloadMap['vendor.archived'];
      return { entityType: 'vendor', entityId: p.vendorId, founderId: null };
    }
    case 'bill.created': {
      const p = event.payload as EventPayloadMap['bill.created'];
      return { entityType: 'bill', entityId: p.billId, founderId: p.createdByFounderId };
    }
    case 'bill.archived': {
      const p = event.payload as EventPayloadMap['bill.archived'];
      return { entityType: 'bill', entityId: p.billId, founderId: null };
    }
    case 'vendor.paymentRecorded': {
      const p = event.payload as EventPayloadMap['vendor.paymentRecorded'];
      return { entityType: 'payment', entityId: p.paymentId, founderId: p.recordedByFounderId };
    }
    case 'asset.created': {
      const p = event.payload as EventPayloadMap['asset.created'];
      return { entityType: 'asset', entityId: p.assetId, founderId: p.createdByFounderId };
    }
    case 'asset.updated': {
      const p = event.payload as EventPayloadMap['asset.updated'];
      return { entityType: 'asset', entityId: p.assetId, founderId: null };
    }
    case 'asset.archived': {
      const p = event.payload as EventPayloadMap['asset.archived'];
      return { entityType: 'asset', entityId: p.assetId, founderId: null };
    }
    case 'asset.disposed': {
      const p = event.payload as EventPayloadMap['asset.disposed'];
      return { entityType: 'asset', entityId: p.assetId, founderId: p.disposedByFounderId };
    }
    case 'subscription.created': {
      const p = event.payload as EventPayloadMap['subscription.created'];
      return {
        entityType: 'subscription',
        entityId: p.subscriptionId,
        founderId: p.createdByFounderId,
      };
    }
    case 'subscription.updated': {
      const p = event.payload as EventPayloadMap['subscription.updated'];
      return { entityType: 'subscription', entityId: p.subscriptionId, founderId: null };
    }
    case 'subscription.archived': {
      const p = event.payload as EventPayloadMap['subscription.archived'];
      return { entityType: 'subscription', entityId: p.subscriptionId, founderId: null };
    }
    case 'subscription.renewalRecorded': {
      const p = event.payload as EventPayloadMap['subscription.renewalRecorded'];
      return { entityType: 'renewal', entityId: p.renewalId, founderId: null };
    }
    case 'deal.created': {
      const p = event.payload as EventPayloadMap['deal.created'];
      return { entityType: 'deal', entityId: p.dealId, founderId: p.createdByFounderId };
    }
    case 'deal.updated': {
      const p = event.payload as EventPayloadMap['deal.updated'];
      return { entityType: 'deal', entityId: p.dealId, founderId: null };
    }
    case 'deal.completed': {
      const p = event.payload as EventPayloadMap['deal.completed'];
      return { entityType: 'deal', entityId: p.dealId, founderId: null };
    }
    case 'deal.archived': {
      const p = event.payload as EventPayloadMap['deal.archived'];
      return { entityType: 'deal', entityId: p.dealId, founderId: null };
    }
    case 'officeExpense.created': {
      const p = event.payload as EventPayloadMap['officeExpense.created'];
      return {
        entityType: 'office-expense',
        entityId: p.officeExpenseId,
        founderId: p.createdByFounderId,
      };
    }
    case 'moneyDeposit.created': {
      const p = event.payload as EventPayloadMap['moneyDeposit.created'];
      return {
        entityType: 'money-deposit',
        entityId: p.moneyDepositId,
        founderId: p.createdByFounderId,
      };
    }
    case 'budget.created': {
      const p = event.payload as EventPayloadMap['budget.created'];
      return { entityType: 'budget', entityId: p.budgetId, founderId: p.createdByFounderId };
    }
    case 'budget.updated': {
      const p = event.payload as EventPayloadMap['budget.updated'];
      return { entityType: 'budget', entityId: p.budgetId, founderId: null };
    }
    case 'budget.archived': {
      const p = event.payload as EventPayloadMap['budget.archived'];
      return { entityType: 'budget', entityId: p.budgetId, founderId: null };
    }
    case 'document.uploaded': {
      const p = event.payload as EventPayloadMap['document.uploaded'];
      return { entityType: 'document', entityId: p.documentId, founderId: p.uploadedByFounderId };
    }
    case 'document.archived': {
      const p = event.payload as EventPayloadMap['document.archived'];
      return { entityType: 'document', entityId: p.documentId, founderId: null };
    }
    // Every close event is ABOUT the fiscal period, not the run — a run is
    // one attempt, and the thing an auditor asks the history of is the
    // period. The run id stays in the payload for correlation.
    case 'close.started': {
      const p = event.payload as EventPayloadMap['close.started'];
      return {
        entityType: 'fiscal-period',
        entityId: p.fiscalPeriodId,
        founderId: p.startedByFounderId,
      };
    }
    case 'close.entriesPosted': {
      const p = event.payload as EventPayloadMap['close.entriesPosted'];
      return {
        entityType: 'fiscal-period',
        entityId: p.fiscalPeriodId,
        founderId: p.postedByFounderId,
      };
    }
    case 'close.periodLocked': {
      const p = event.payload as EventPayloadMap['close.periodLocked'];
      return {
        entityType: 'fiscal-period',
        entityId: p.fiscalPeriodId,
        founderId: p.lockedByFounderId,
      };
    }
    case 'close.periodReopened': {
      const p = event.payload as EventPayloadMap['close.periodReopened'];
      return {
        entityType: 'fiscal-period',
        entityId: p.fiscalPeriodId,
        founderId: p.reopenedByFounderId,
      };
    }
    default:
      return { entityType: null, entityId: null, founderId: null };
  }
}

export function registerAuditChainSubscriber(
  bus: EventBus,
  service: AuditTrailService = auditTrailService,
): Subscription {
  return bus.subscribe('*', async (event) => {
    if (!CHAINED_EVENT_TYPES.has(event.eventType)) {
      return;
    }
    const { entityType, entityId, founderId } = extractEntity(event);
    await service.record({
      eventType: event.eventType,
      entityType,
      entityId,
      founderId,
      payload: event.payload,
      occurredAt: event.occurredAt,
      requestId: event.requestId,
      correlationId: event.correlationId,
    });
  });
}
