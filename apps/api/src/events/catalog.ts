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
  reportType:
    | 'trial-balance'
    | 'founder-equity-statement'
    | 'profit-and-loss'
    | 'vat-summary'
    // The primary financial statements (M16, FR-150…FR-158).
    // `financial-statements` is the three of them produced together with
    // their cross-statement tie-outs, not a fourth report.
    | 'balance-sheet'
    | 'income-statement'
    | 'statement-of-retained-earnings'
    | 'financial-statements'
    // FR-154 — the fourth primary statement, both presentations at once. Its
    // own member for the same reason `basis-comparison` below is: somebody
    // running it went looking for why the profit and the bank balance
    // disagree, which is a different question from any of the three above.
    | 'cash-flow-statement'
    // FR-156 — the same period on the cash basis and the accrual basis, side
    // by side. Its own member rather than a second `income-statement`: it
    // produces no figure the Income Statement does not, but somebody running
    // it went looking for the DIFFERENCE between the two bases, and an audit
    // trail recording it as an ordinary Income Statement would lose that.
    | 'basis-comparison'
    // The ledger (FR-50…FR-53) — one account's own history, and the
    // cross-account view of the same thing. Not statements: they classify
    // positions at a moment, a ledger lists postings in sequence.
    | 'account-ledger'
    | 'general-ledger'
    // The exports (FR-203, FR-204). Neither produces a figure of its own —
    // both are assemblies of what the reports above already computed — but
    // both are a read of the whole book, which is worth recording.
    | 'accountant-pack'
    | 'data-export';
}

/**
 * FR-200 / PRD §33: "Every import is reversible as a unit, and is recorded
 * in the audit trail as ONE event with its row count and source file
 * checksum."
 *
 * One event for the whole file, never one per row — an import of four
 * hundred transactions is one thing a person did, and four hundred audit
 * rows would bury it. The checksum ties the event to the exact bytes, long
 * after the file itself is gone from the founder's laptop.
 *
 * `importRunId` is the same id stamped on every journal entry the import
 * posted, as `sourceId` beside `sourceType: 'IMPORT'` — so the entries this
 * event is about can be found, and reversed together, from the event alone
 * (TR-TXN-04, the mechanism `JournalEntry.sourceType`'s own comment
 * describes).
 */
export interface ImportCommittedPayload {
  importRunId: string;
  kind: string;
  fileName: string;
  /** SHA-256 of the uploaded file's bytes. */
  contentHash: string;
  rowCount: number;
  createdCount: number;
  journalEntryCount: number;
  importedByFounderId: string;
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

/** Architecture §22 AT-01 explicitly names "login" as an audited action.
 * These three carry ONLY a founder id / attempted name — never a
 * password, token, or hash (founder decision 2026-07-20: no sensitive
 * authentication material in the audit trail). */
export interface AuthLoginSucceededPayload {
  founderId: string;
}

export interface AuthLoginFailedPayload {
  /** Whether the submitted name matched a real founder, for a
   * `stage: 'password'` failure — always `true` for `stage: 'mfa'` (the
   * provisional token already names a known founder). Deliberately a
   * boolean, never the raw submitted string (Security & Integrity Audit,
   * 2026-08-11): the `name` field has no format constraint, so a founder
   * who mistypes their password into it — a common autofill/muscle-memory
   * slip — must never have that value land verbatim in a table that is
   * immutable and can never be edited or deleted (trg_7). This still
   * preserves the real forensic distinction the audit trail needs: an
   * unrecognized-name attempt vs. a known-founder-wrong-password attempt. */
  attemptedNameRecognized: boolean;
  /** Set whenever the founder is known — always for `stage: 'mfa'`
   * (the provisional token already names one), and for `stage: 'password'`
   * only when the attempted name matched a real founder (i.e. the failure
   * was specifically a wrong password, not an unrecognized name). Never
   * used to change the client-visible response, which stays uniform
   * (Auth Service's own timing-safe design) regardless of which case
   * this is. */
  founderId: string | null;
  /** Which step of login failed — a wrong password, or a wrong TOTP code
   * after the password already succeeded. */
  stage: 'password' | 'mfa';
}

export interface AuthLogoutPayload {
  founderId: string;
}

/** Bank Reconciliation Engine (Architecture §12, founder decisions
 * 2026-07-21). All four are added to the Audit Trail's chain subscriber
 * allowlist ("every reconciliation action must appear in the Audit
 * Trail") — reusing the same infrastructure the MFA/Tags/Journal events
 * already chain through, never a parallel audit mechanism. */
export interface ReconciliationImportedPayload {
  statementImportId: string;
  moneyAccountId: string;
  lineCount: number;
  importedByFounderId: string;
}

export interface ReconciliationMatchResolvedPayload {
  matchId: string;
  moneyAccountId: string;
  matchType: string;
  resolution: string;
  resolvedByFounderId: string;
}

export interface ReconciliationCompletedPayload {
  statementImportId: string;
  moneyAccountId: string;
  reportId: string;
  completedByFounderId: string;
}

export interface ReconciliationReopenedPayload {
  statementImportId: string;
  moneyAccountId: string;
  reopenedByFounderId: string;
}

/** Client Due (Architecture §14.1, founder decisions 2026-07-23). Added
 * to the Audit Trail's chain subscriber allowlist, same as every prior
 * module's events — reusing existing infrastructure, never a parallel
 * audit mechanism. */
export interface ClientCreatedPayload {
  clientId: string;
  name: string;
}

export interface ClientUpdatedPayload {
  clientId: string;
  name: string;
}

export interface ClientArchivedPayload {
  clientId: string;
}

export interface InvoiceCreatedPayload {
  invoiceId: string;
  invoiceNumber: string;
  clientId: string;
  createdByFounderId: string;
}

export interface InvoiceArchivedPayload {
  invoiceId: string;
}

/** Fired alongside `journal.posted` for the same entry — recordReceipt
 * uses JournalPostingService.postWithinTransaction (never the public
 * post()), so it owns publishing its own post-commit events, same as
 * journal.reverse() already does for its own composed write. */
export interface ClientReceiptRecordedPayload {
  receiptId: string;
  invoiceId: string;
  clientId: string;
  journalEntryId: string;
  amount: string;
  recordedByFounderId: string;
}

/** Vendor Due (Architecture §14.2, founder decisions 2026-07-23). Same
 * shape as Client Due's own events, mirrored — added to the Audit
 * Trail's chain subscriber allowlist, reusing existing infrastructure. */
export interface VendorCreatedPayload {
  vendorId: string;
  name: string;
}

export interface VendorUpdatedPayload {
  vendorId: string;
  name: string;
}

export interface VendorArchivedPayload {
  vendorId: string;
}

export interface BillCreatedPayload {
  billId: string;
  billNumber: string;
  vendorId: string;
  createdByFounderId: string;
}

export interface BillArchivedPayload {
  billId: string;
}

/** Fired alongside `journal.posted` for the same entry — recordPayment
 * uses JournalPostingService.postWithinTransaction (never the public
 * post()), so it owns publishing its own post-commit events, same as
 * journal.reverse() and client.receiptRecorded already do for their own
 * composed writes. */
export interface VendorPaymentRecordedPayload {
  paymentId: string;
  billId: string;
  vendorId: string;
  journalEntryId: string;
  amount: string;
  recordedByFounderId: string;
}

/** Company Asset Register (Architecture §13, founder decisions
 * 2026-07-27). `asset.created` fires alongside a republished
 * `journal.posted` for the same acquisition entry, same reasoning as
 * `client.receiptRecorded`/`vendor.paymentRecorded` — acquireAsset uses
 * JournalPostingService.postWithinTransaction (never the public post()),
 * so it owns publishing its own post-commit events. */
export interface AssetCreatedPayload {
  assetId: string;
  name: string;
  createdByFounderId: string;
}

export interface AssetUpdatedPayload {
  assetId: string;
  name: string;
}

export interface AssetArchivedPayload {
  assetId: string;
}

/** Fired alongside a republished `journal.posted` for the disposal
 * entry, same reasoning as AssetCreatedPayload above. */
export interface AssetDisposedPayload {
  assetId: string;
  disposalJournalEntryId: string;
  disposedByFounderId: string;
}

export interface SubscriptionCreatedPayload {
  subscriptionId: string;
  name: string;
  createdByFounderId: string;
}

export interface SubscriptionUpdatedPayload {
  subscriptionId: string;
  name: string;
}

export interface SubscriptionArchivedPayload {
  subscriptionId: string;
}

export interface SubscriptionRenewalRecordedPayload {
  renewalId: string;
  subscriptionId: string;
  journalEntryId: string;
  amount: string;
}

/** Client Management & Business Operations (founder decisions 2026-07-31/
 * 2026-08-09). Deal has no journal entry of its own (only its Invoices'
 * Receipts post to the ledger), so unlike Asset/Subscription there is no
 * `journal.posted` republished alongside `deal.created`. Added to the
 * Audit Trail's chain subscriber allowlist, same as every prior module. */
export interface DealCreatedPayload {
  dealId: string;
  clientId: string;
  title: string;
  createdByFounderId: string;
}

export interface DealUpdatedPayload {
  dealId: string;
  title: string;
}

export interface DealCompletedPayload {
  dealId: string;
}

export interface DealArchivedPayload {
  dealId: string;
}

/** Fired alongside a republished `journal.posted` for the posting entry,
 * same reasoning as AssetCreatedPayload/SubscriptionRenewalRecordedPayload
 * — recordExpense (via OfficeExpenseUnitOfWork) posts within an externally
 * composed transaction, so the service owns publishing its own post-commit
 * events. */
export interface OfficeExpenseCreatedPayload {
  officeExpenseId: string;
  journalEntryId: string;
  amount: string;
  createdByFounderId: string;
}

/** Fired alongside a republished `journal.posted` for the posting entry,
 * same reasoning as OfficeExpenseCreatedPayload — createMoneyDeposit (via
 * MoneyDepositUnitOfWork) posts within an externally composed
 * transaction, so the service owns publishing its own post-commit
 * events. */
export interface MoneyDepositCreatedPayload {
  moneyDepositId: string;
  journalEntryId: string;
  amount: string;
  createdByFounderId: string;
}

/** Budget (Architecture §16, founder decision 2026-08-10). A Budget never
 * posts to the ledger (no journal entry, unlike OfficeExpenseCreatedPayload)
 * — it's a founder-set spending limit only, same "no journal.posted
 * republish" reasoning as DealCreatedPayload. */
export interface BudgetCreatedPayload {
  budgetId: string;
  categoryAccountId: string;
  month: string;
  createdByFounderId: string;
}

export interface BudgetUpdatedPayload {
  budgetId: string;
}

export interface BudgetArchivedPayload {
  budgetId: string;
}

/** Documents Vault (Architecture §23, founder decision 2026-08-10). A
 * Document never posts to the ledger — same "no journal.posted republish"
 * reasoning as BudgetCreatedPayload/DealCreatedPayload. */
export interface DocumentUploadedPayload {
  documentId: string;
  linkedEntityType: string;
  linkedEntityId: string;
  uploadedByFounderId: string;
}

export interface DocumentArchivedPayload {
  documentId: string;
}

/** Period Close (PRD M15, TR §5.7). Ids and bare facts only, per the
 * payload discipline above — never the net income, the distributions, or
 * any figure the verification computed; those have one source of truth and
 * it is the ledger, not an event.
 *
 * `close.periodReopened` is the exception that carries prose: FR-144 and
 * TR-CLO-02 require the REASON itself to reach the audit trail, and a
 * reason that is only in a service log is a reason nobody can audit. */
export interface CloseStartedPayload {
  closeRunId: string;
  fiscalPeriodId: string;
  startedByFounderId: string;
}

export interface CloseEntriesPostedPayload {
  closeRunId: string;
  fiscalPeriodId: string;
  /** The closing entries this run posted — between one and four, since a
   * step with nothing to close posts nothing (FR-142). */
  entryIds: string[];
  postedByFounderId: string;
}

export interface ClosePeriodLockedPayload {
  closeRunId: string;
  fiscalPeriodId: string;
  lockedByFounderId: string;
}

export interface ClosePeriodReopenedPayload {
  closeRunId: string;
  fiscalPeriodId: string;
  reopenedByFounderId: string;
  reason: string;
  reversalEntryIds: string[];
}

/**
 * Alerting (FR-194).
 *
 * A failed integrity check used to reach the user through nothing: the
 * nightly workflow turned a GitHub Actions run red and that was the whole
 * notification path. The needs-attention panel (FR-176) now shows it on the
 * dashboard, which covers the founder who is looking at the dashboard — and
 * covers nobody else.
 *
 * These three are the notification path. They are deliberately NOT in the
 * audit-chain subscriber's allowlist, which is the only place in this
 * codebase that rule is broken and the reason is specific: Alerting Service
 * writes the durable record ITSELF, synchronously, through
 * `AuditTrailService.record()`, and only publishes once that write has
 * returned. Chaining them again would append a second, duplicate row for
 * every alert. The precedent is `journal.posted`'s — publish after the
 * write, never instead of it — and the reason the order is inverted from
 * the usual subscriber arrangement is that an alert nobody can look up
 * later is not an alert. Best-effort delivery is right for a UI
 * invalidation signal and wrong for the record of a failure.
 *
 * Payload discipline holds (§2.4): ids and bare facts. The alert's prose,
 * its counts and which checks failed live in the record these ids point at,
 * not in the envelope.
 */
export interface AlertRaisedPayload {
  /** The alert record's own id — the `audit_events` row Alerting Service
   * wrote before publishing this. Everything about the alert is read back
   * through it. */
  alertId: string;
  kind: 'INTEGRITY_CHECK_FAILED';
  /** Only a FAIL raises an alert, so this is one value today. It is on the
   * envelope so a future delivery channel can decide whether to wake
   * somebody without first fetching the record. */
  severity: 'CRITICAL';
  /** Stable across every re-detection of the same failure — the key that
   * stops one broken check shouting every night until it is ignored. */
  fingerprint: string;
}

export interface AlertAcknowledgedPayload {
  alertId: string;
  acknowledgedByFounderId: string;
}

/** The failure an alert described is gone: the check that raised it passed
 * again. Emitted by Alerting Service's own check, never by a founder. */
export interface AlertResolvedPayload {
  alertId: string;
  fingerprint: string;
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
  'import.committed': ImportCommittedPayload;
  'tag.created': TagCreatedPayload;
  'tag.renamed': TagRenamedPayload;
  'tag.archived': TagArchivedPayload;
  'tag.attached': TagAttachedPayload;
  'tag.detached': TagDetachedPayload;
  'auth.login.succeeded': AuthLoginSucceededPayload;
  'auth.login.failed': AuthLoginFailedPayload;
  'auth.logout': AuthLogoutPayload;
  'reconciliation.imported': ReconciliationImportedPayload;
  'reconciliation.matchResolved': ReconciliationMatchResolvedPayload;
  'reconciliation.completed': ReconciliationCompletedPayload;
  'reconciliation.reopened': ReconciliationReopenedPayload;
  'client.created': ClientCreatedPayload;
  'client.updated': ClientUpdatedPayload;
  'client.archived': ClientArchivedPayload;
  'invoice.created': InvoiceCreatedPayload;
  'invoice.archived': InvoiceArchivedPayload;
  'client.receiptRecorded': ClientReceiptRecordedPayload;
  'vendor.created': VendorCreatedPayload;
  'vendor.updated': VendorUpdatedPayload;
  'vendor.archived': VendorArchivedPayload;
  'bill.created': BillCreatedPayload;
  'bill.archived': BillArchivedPayload;
  'vendor.paymentRecorded': VendorPaymentRecordedPayload;
  'asset.created': AssetCreatedPayload;
  'asset.updated': AssetUpdatedPayload;
  'asset.archived': AssetArchivedPayload;
  'asset.disposed': AssetDisposedPayload;
  'subscription.created': SubscriptionCreatedPayload;
  'subscription.updated': SubscriptionUpdatedPayload;
  'subscription.archived': SubscriptionArchivedPayload;
  'subscription.renewalRecorded': SubscriptionRenewalRecordedPayload;
  'deal.created': DealCreatedPayload;
  'deal.updated': DealUpdatedPayload;
  'deal.completed': DealCompletedPayload;
  'deal.archived': DealArchivedPayload;
  'officeExpense.created': OfficeExpenseCreatedPayload;
  'moneyDeposit.created': MoneyDepositCreatedPayload;
  'budget.created': BudgetCreatedPayload;
  'budget.updated': BudgetUpdatedPayload;
  'budget.archived': BudgetArchivedPayload;
  'document.uploaded': DocumentUploadedPayload;
  'document.archived': DocumentArchivedPayload;
  'close.started': CloseStartedPayload;
  'close.entriesPosted': CloseEntriesPostedPayload;
  'close.periodLocked': ClosePeriodLockedPayload;
  'close.periodReopened': ClosePeriodReopenedPayload;
  'alert.raised': AlertRaisedPayload;
  'alert.acknowledged': AlertAcknowledgedPayload;
  'alert.resolved': AlertResolvedPayload;
}

export type EventType = keyof EventPayloadMap;

/** Distributive: `NfosEvent` (no argument) is a discriminated union over
 * every event type, so a wildcard subscriber can narrow on `eventType`. */
export type NfosEvent<T extends EventType = EventType> = T extends EventType
  ? DomainEvent<T, EventPayloadMap[T]>
  : never;
