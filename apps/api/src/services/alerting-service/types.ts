/**
 * ══════════════════════════════════════════════════════════════════════
 *  Alerting (FR-194) — the notification path a failed integrity check
 *  never had.
 * ══════════════════════════════════════════════════════════════════════
 *
 * Before this, a failed check reached a person through exactly one thing:
 * a red run in GitHub Actions. FR-176 then put it on the dashboard's
 * needs-attention panel, which is real coverage and is not duplicated
 * here — `attention.ts` still owns the on-screen surface, computes its own
 * verdict from the same engine, and nothing in this module feeds it.
 *
 * What was missing, and what this is, is a path that reaches somebody who
 * is **not looking at the dashboard**.
 *
 * ── The three things an alert has to be ─────────────────────────────────
 *
 * 1. **Durable.** It survives a restart, and it survives nobody being
 *    logged in when it fired. A broadcast to whoever happens to be
 *    connected is not an alert; it is a coincidence.
 * 2. **Queryable.** Somebody arriving on Monday can ask what fired over
 *    the weekend and get an answer with dates on it.
 * 3. **Acknowledgeable.** A founder can say "seen" and have that recorded.
 *    Without it the same failure shouts every night until it is ignored,
 *    and an alert that is ignored is worse than no alert — it trains the
 *    reader to dismiss the channel that will one day carry something new.
 *
 * ── Where the record lives, and why there is no new table ───────────────
 *
 * In `audit_events`, written through the existing `AuditTrailService`.
 * That table is append-only, hash-chained, indexed on `eventType` and
 * `entityType/entityId`, and its schema comment already says its
 * `eventType` is a plain string precisely so a new kind of record needs no
 * migration. Three facts follow from reusing it and all three are wanted:
 *
 *  - the alert is tamper-evident, like everything else in the trail;
 *  - "raised", "acknowledged" and "resolved" are three appended rows, not
 *    a mutable status column, so the HISTORY of an alert is the record and
 *    an acknowledgement can never be quietly un-done;
 *  - an auditor asking "was this failure noticed, and by whom" reads it in
 *    the same place they read everything else.
 *
 * The alert's own state is therefore DERIVED from its rows, never stored:
 * the newest row for a given alert decides whether it is open,
 * acknowledged or resolved. That is the same discipline the rest of this
 * codebase applies to money (A2 — derive, never store), applied to a
 * status.
 *
 * ── What a delivery channel would need ──────────────────────────────────
 *
 * There is no mailer and no scheduler in this codebase and this module
 * adds neither. What it adds is the two ends a channel plugs into:
 *
 *  - `alert.raised` on the existing event bus, so a channel is a
 *    `subscribe('alert.raised', …)` call in `plugins/event-platform.ts`
 *    and nothing else changes. The WebSocket transport already broadcasts
 *    every event, so a connected client is reached today with no new code.
 *  - `getAlert(alertId)` for the channel to read the prose it should send.
 *    The envelope carries ids only (payload discipline §2.4), so the
 *    channel fetches the record rather than rendering an event.
 *
 * A channel also needs somebody to send to. There is no notification
 * preference, address or quiet-hours model anywhere in this product yet;
 * that is the gap to close before an email channel is worth building, and
 * it is a product decision, not a plumbing one.
 */

export type AlertKind = 'INTEGRITY_CHECK_FAILED';

/** Only a FAIL raises an alert. A warning is a real signal and it already
 * reaches the dashboard panel (FR-176) — it does not deserve a channel
 * that can wake somebody, and a severity that is used for everything stops
 * meaning anything. */
export type AlertSeverity = 'CRITICAL';

export type AlertStatus = 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';

/**
 * The alert record, exactly as it is written into the trail's payload.
 *
 * Every string is written HERE and is rendered verbatim by whatever
 * eventually delivers it. That is deliberate: an email and a screen must
 * not be able to describe the same failure differently, and a channel that
 * composes its own prose from `failed` and `failedCheckIds` is a second
 * place where the wording of a serious message can drift.
 *
 * Vocabulary is Simple-mode (V-01) throughout — an alert reaches whoever
 * is on the receiving end, and there is no mode switch on an email.
 */
export interface AlertRecord {
  kind: AlertKind;
  severity: AlertSeverity;
  /**
   * Stable across every re-detection of the same failure, and different
   * the moment a different check fails. This is the whole anti-wallpaper
   * mechanism: a run that finds a failure already known does not raise a
   * second alert, and a run that finds a NEW failure does, even while the
   * old one is still acknowledged.
   */
  fingerprint: string;
  title: string;
  /** What it means and what to do about it, in one paragraph. */
  body: string;
  actionLabel: string;
  actionHref: string;
  /** How many checks failed and warned when this was raised. Kept on the
   * record so an alert read six weeks later still says what it said at the
   * time, rather than being re-rendered against today's ledger. */
  failed: number;
  warnings: number;
  /** The engine's own stable check ids that failed. A channel can name
   * which without re-running anything. */
  failedCheckIds: string[];
  /** ISO 8601, server-assigned. */
  detectedAt: string;
}

export interface Alert extends AlertRecord {
  /** The `audit_events` row id of the raise. Everything about this alert
   * — its acknowledgement, its resolution — points back at this. */
  id: string;
  status: AlertStatus;
  raisedAt: Date;
  acknowledgedAt: Date | null;
  acknowledgedByFounderId: string | null;
  resolvedAt: Date | null;
}

export interface AlertListFilter {
  status?: AlertStatus;
}

/** What one run of the check did. Every field is a different thing having
 * happened, and a caller (a CLI, a future job, a test) needs to tell them
 * apart: raising, staying quiet about something already known, and closing
 * something that has gone away are three outcomes, not one. */
export interface VerificationCheckOutcome {
  /** True when the integrity engine reported no failures at all. */
  booksAreSound: boolean;
  /** The alert this run raised, or null if it raised none. */
  raised: Alert | null;
  /** The failure is still true and was already known, so nothing was
   * raised. This is the field that proves the anti-wallpaper rule fired
   * rather than the check simply passing. */
  alreadyKnown: Alert | null;
  /** Alerts closed because the failure they described is gone. */
  resolved: Alert[];
}

export interface AlertingService {
  /**
   * Runs the integrity check and reconciles the alert log against the
   * result: raise what is newly wrong, resolve what is no longer wrong,
   * say nothing about what is already known.
   *
   * Deliberately NOT wired to any domain event. Running every ledger
   * invariant on every recorded transaction would make the product slower
   * for a question nobody asked at that moment. This is called by whoever
   * decides it is time — an endpoint today, a scheduled job when one
   * exists.
   */
  checkVerification(): Promise<VerificationCheckOutcome>;
  listAlerts(filter?: AlertListFilter): Promise<Alert[]>;
  /** Throws NotFoundError when no such alert exists. */
  getAlert(alertId: string): Promise<Alert>;
  /**
   * Records that a founder has seen it.
   *
   * Idempotent: acknowledging an already-acknowledged alert returns it
   * unchanged rather than failing. Someone who taps "Seen" twice has said
   * the same true thing twice, and an error there would be the product
   * arguing with them about it.
   */
  acknowledge(alertId: string, founderId: string): Promise<Alert>;
}
