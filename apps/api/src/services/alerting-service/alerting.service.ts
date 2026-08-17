import type { AuditEvent } from '@prisma/client';
import { NotFoundError } from '../../errors/AppError.js';
import { eventBus, type EventPublisher } from '../../events/event-bus.js';
import { createEvent } from '../../events/event-factory.js';
import { auditTrailService } from '../audit-trail-service/audit-trail.service.js';
import type { AuditTrailService } from '../audit-trail-service/types.js';
import { verificationReportService } from '../verification-report-service/verification-report.service.js';
import type { VerificationReportService } from '../verification-report-service/types.js';
import type {
  Alert,
  AlertListFilter,
  AlertRecord,
  AlertStatus,
  AlertingService,
  VerificationCheckOutcome,
} from './types.js';

/** The trail row types this module writes. Kept as constants because they
 * are also the query filter, and a typo in one of two string literals
 * would silently return an empty alert list rather than fail. */
const RAISED = 'alert.raised';
const ACKNOWLEDGED = 'alert.acknowledged';
const RESOLVED = 'alert.resolved';

/** What every alert row is ABOUT, for the trail's own entity index. */
const ALERT_ENTITY = 'alert';

/**
 * How much alert history one read walks.
 *
 * The audit-event repository caps a page at 200 and every alert produces
 * at most three rows, so this covers roughly the last sixty alerts. That
 * is far more than a system which has ever raised one needs, and the cap
 * exists so a single request can never scan a trail that has grown for
 * years. If it is ever reached, the oldest RESOLVED alerts fall off the
 * list first, which is the right thing to lose — but the raise path reads
 * the same window, so this is also the honest limit on how far back
 * de-duplication can see, and that is why it is a named constant and not
 * an inline 200.
 */
const HISTORY_LIMIT = 200;

/**
 * Alerting (FR-194). See `types.ts` for the design and for what a delivery
 * channel would need.
 *
 * ── The order of operations, and why it is this way round ───────────────
 *
 * Write the record, then publish the event. Never the reverse, and never
 * only the event.
 *
 * The bus is explicitly best-effort: asynchronous, no replay, failures
 * logged and dropped. That is the right contract for a "go re-fetch"
 * signal and the wrong one for the record of a failed integrity check —
 * an alert delivered to nobody and stored nowhere never existed. So the
 * durable write is awaited and its failure is the caller's failure, and
 * the event is published afterwards carrying only the id of a row that is
 * already there. This is `journal.posted`'s own precedent: the event
 * follows the commit and announces it; it is not the commit.
 *
 * The corollary is that these three event types are NOT in the audit-chain
 * subscriber's allowlist — the row already exists by the time the event is
 * published, and chaining would append a duplicate. `catalog.ts` says so
 * at the payload definitions, which is where somebody adding an event type
 * to the allowlist will be looking.
 */
export class AlertingServiceImpl implements AlertingService {
  constructor(
    private readonly verification: VerificationReportService = verificationReportService,
    private readonly trail: AuditTrailService = auditTrailService,
    private readonly events: EventPublisher = eventBus,
    private readonly now: () => Date = () => new Date(),
  ) {}

  /**
   * One run of the check, reconciled against what is already known.
   *
   * Three outcomes, and the middle one is the point of the whole module:
   *
   *   the books are sound          → resolve every alert still standing
   *   a NEW failure                → raise one alert
   *   a failure already known      → say nothing, and report that it said
   *                                  nothing rather than pretending it
   *                                  passed
   *
   * "Already known" covers both OPEN and ACKNOWLEDGED, and that is the
   * anti-wallpaper rule: acknowledging silences a failure until it goes
   * away and comes back, not until tomorrow. A different check failing
   * produces a different fingerprint and raises regardless — being told
   * about a new problem is never suppressed by having seen an old one.
   */
  async checkVerification(): Promise<VerificationCheckOutcome> {
    const report = await this.verification.run();
    const failedCheckIds = report.findings
      .filter((finding) => finding.status === 'FAIL')
      .map((finding) => finding.id)
      .sort();

    const booksAreSound = report.failed === 0;
    const alerts = await this.listAlerts();
    const standing = alerts.filter((alert) => alert.status !== 'RESOLVED');

    if (booksAreSound) {
      const resolved = await this.resolveAll(standing);
      return { booksAreSound: true, raised: null, alreadyKnown: null, resolved };
    }

    const fingerprint = fingerprintOf(failedCheckIds, report.failed);
    const known = standing.find((alert) => alert.fingerprint === fingerprint) ?? null;

    // Anything still standing that describes a DIFFERENT failure no longer
    // describes anything true — this run just looked and did not find it.
    const stale = standing.filter((alert) => alert.fingerprint !== fingerprint);
    const resolved = await this.resolveAll(stale);

    if (known) {
      return { booksAreSound: false, raised: null, alreadyKnown: known, resolved };
    }

    const raised = await this.raise({
      kind: 'INTEGRITY_CHECK_FAILED',
      severity: 'CRITICAL',
      fingerprint,
      title: `${plural(report.failed, 'safety check', 'safety checks')} on your books failed`,
      body:
        'A check that proves your records add up did not pass. Until it is resolved, treat every ' +
        'figure and every report in this app as unreliable — including any you have already sent ' +
        'to someone. Open the checks screen to read which one failed and what it means.',
      actionLabel: 'See what failed',
      actionHref: '/verification',
      failed: report.failed,
      warnings: report.warnings,
      failedCheckIds,
      detectedAt: this.now().toISOString(),
    });

    return { booksAreSound: false, raised, alreadyKnown: null, resolved };
  }

  /**
   * Every alert, newest first, with its state derived from its own rows.
   *
   * One read, then a fold. Reading the raises and then fanning out one
   * query per alert for its acknowledgement would be N+1 against a table
   * that is only ever appended to — and the acknowledgements are in the
   * same page as the raises anyway, because they are recent by definition.
   */
  async listAlerts(filter: AlertListFilter = {}): Promise<Alert[]> {
    const { events } = await this.trail.list(
      { entityType: ALERT_ENTITY },
      { limit: HISTORY_LIMIT },
    );

    const acknowledgements = new Map<string, AuditEvent>();
    const resolutions = new Map<string, AuditEvent>();
    const raises: AuditEvent[] = [];

    // Newest first (the repository orders by sequence desc), so the FIRST
    // row seen for an alert id is its latest — hence `if (!has)`. An alert
    // that was somehow acknowledged twice reports the earliest moment
    // somebody said they had seen it, which is the true answer.
    for (const row of events) {
      if (row.eventType === RAISED) {
        raises.push(row);
      } else if (row.eventType === ACKNOWLEDGED && row.entityId) {
        acknowledgements.set(row.entityId, row);
      } else if (row.eventType === RESOLVED && row.entityId) {
        resolutions.set(row.entityId, row);
      }
    }

    const alerts = raises.map((row) =>
      toAlert(row, acknowledgements.get(row.id) ?? null, resolutions.get(row.id) ?? null),
    );

    return filter.status ? alerts.filter((alert) => alert.status === filter.status) : alerts;
  }

  async getAlert(alertId: string): Promise<Alert> {
    const alert = (await this.listAlerts()).find((candidate) => candidate.id === alertId);
    if (!alert) {
      throw new NotFoundError(`Alert ${alertId} does not exist`);
    }
    return alert;
  }

  async acknowledge(alertId: string, founderId: string): Promise<Alert> {
    const alert = await this.getAlert(alertId);
    // Idempotent — see the interface comment. Note this does NOT skip a
    // RESOLVED alert: "I saw that this happened" is still worth recording
    // about a failure that has since been fixed, and it is the sentence an
    // auditor asks for.
    if (alert.status === 'ACKNOWLEDGED') {
      return alert;
    }

    const row = await this.trail.record({
      eventType: ACKNOWLEDGED,
      entityType: ALERT_ENTITY,
      entityId: alertId,
      founderId,
      payload: { alertId, acknowledgedByFounderId: founderId },
      occurredAt: this.now().toISOString(),
      requestId: null,
      correlationId: null,
    });

    this.events.publish(
      createEvent('alert.acknowledged', { alertId, acknowledgedByFounderId: founderId }),
    );

    return {
      ...alert,
      status: 'ACKNOWLEDGED',
      acknowledgedAt: row.occurredAt,
      acknowledgedByFounderId: founderId,
    };
  }

  private async raise(record: AlertRecord): Promise<Alert> {
    const row = await this.trail.record({
      eventType: RAISED,
      entityType: ALERT_ENTITY,
      // The raise has no entity to point at — it IS the entity, and its
      // own row id becomes the id every later row references. Null rather
      // than a placeholder: the column is a UUID and inventing one would
      // put a value in the trail that names nothing.
      entityId: null,
      // No founder caused this. A check failed; nobody did it. The column
      // is nullable for exactly this case.
      founderId: null,
      payload: record,
      occurredAt: record.detectedAt,
      requestId: null,
      correlationId: null,
    });

    this.events.publish(
      createEvent('alert.raised', {
        alertId: row.id,
        kind: record.kind,
        severity: record.severity,
        fingerprint: record.fingerprint,
      }),
    );

    return {
      ...record,
      id: row.id,
      status: 'OPEN',
      raisedAt: row.occurredAt,
      acknowledgedAt: null,
      acknowledgedByFounderId: null,
      resolvedAt: null,
    };
  }

  /** Sequential, not `Promise.all`: every write goes through the audit
   * chain's SERIALIZABLE transaction, which reads the chain tip and
   * appends. Firing them concurrently would make them contend for that tip
   * and abort each other for no gain — there are never more than a handful
   * of standing alerts. */
  private async resolveAll(alerts: readonly Alert[]): Promise<Alert[]> {
    const resolved: Alert[] = [];
    for (const alert of alerts) {
      resolved.push(await this.resolve(alert));
    }
    return resolved;
  }

  private async resolve(alert: Alert): Promise<Alert> {
    const row = await this.trail.record({
      eventType: RESOLVED,
      entityType: ALERT_ENTITY,
      entityId: alert.id,
      founderId: null,
      payload: { alertId: alert.id, fingerprint: alert.fingerprint },
      occurredAt: this.now().toISOString(),
      requestId: null,
      correlationId: null,
    });

    this.events.publish(
      createEvent('alert.resolved', { alertId: alert.id, fingerprint: alert.fingerprint }),
    );

    return { ...alert, status: 'RESOLVED', resolvedAt: row.occurredAt };
  }
}

/**
 * The de-duplication key.
 *
 * Built from WHICH checks failed, not from how many. Two failures becoming
 * one is a different situation and deserves to be said again; the same one
 * failing for the fourth night running is not.
 *
 * The count is the fallback for the case the engine reports failures with
 * no finding ids at all. It is deliberately a *distinguishable* fallback
 * rather than a constant: without it every un-attributed failure would
 * share one fingerprint and the second one would be silently swallowed.
 */
function fingerprintOf(failedCheckIds: readonly string[], failed: number): string {
  return failedCheckIds.length > 0 ? failedCheckIds.join('|') : `unattributed:${failed}`;
}

/**
 * The status is DERIVED, never stored — see `types.ts`. Acknowledgement
 * wins over resolution when both exist, because "somebody saw this" is the
 * more useful thing to show a reader than "it went away on its own", and
 * the resolution timestamp is still on the record beside it.
 */
function toAlert(
  raised: AuditEvent,
  acknowledged: AuditEvent | null,
  resolved: AuditEvent | null,
): Alert {
  const record = raised.payload as unknown as AlertRecord;
  const status: AlertStatus = acknowledged ? 'ACKNOWLEDGED' : resolved ? 'RESOLVED' : 'OPEN';

  return {
    ...record,
    id: raised.id,
    status,
    raisedAt: raised.occurredAt,
    acknowledgedAt: acknowledged?.occurredAt ?? null,
    acknowledgedByFounderId: acknowledged?.founderId ?? null,
    resolvedAt: resolved?.occurredAt ?? null,
  };
}

/** `1 safety check` / `3 safety checks`. */
function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

export const alertingService = new AlertingServiceImpl();
