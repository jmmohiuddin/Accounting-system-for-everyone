import { request } from '../http.js';

/**
 * Alerts (FR-194).
 *
 * A failed integrity check used to reach a person through one thing: a red
 * GitHub Actions run. FR-176's dashboard panel then covered the founder who
 * is looking at the dashboard. These are the durable records behind the
 * path to the one who is not — and, more to the point here, the way a
 * founder says "seen" and has that recorded.
 *
 * ── Why acknowledging matters enough to have its own endpoint ───────────
 *
 * An alert that cannot be dismissed shouts every night until it is ignored,
 * and a channel the reader has learned to ignore is worse than no channel,
 * because it will one day carry something new. The server's own
 * de-duplication is keyed on `fingerprint`, and an acknowledgement is what
 * silences that fingerprint until the check passes and fails again.
 *
 * ── The state is derived, never stored ──────────────────────────────────
 *
 * `status` is computed on the server from the append-only records behind
 * each alert — a raise, then possibly an acknowledgement, then possibly a
 * resolution. There is no mutable status column, so an acknowledgement can
 * never be quietly undone, and nothing in this SDK re-decides it.
 *
 * Shapes are hand-kept against `apps/api/src/api-contracts/alert.ts`, which
 * declares its own Zod schemas rather than adding to `packages/shared` —
 * the Verification Report precedent, taken while several workstreams are in
 * the shared files. Not yet on the `src/api/index.ts` barrel, which is
 * serialised through the team lead; the export line is in this task's
 * report.
 */

export type AlertStatus = 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';

export interface AlertDto {
  id: string;
  kind: 'INTEGRITY_CHECK_FAILED';
  severity: 'CRITICAL';
  status: AlertStatus;
  /** The de-duplication key — which checks failed. Two alerts sharing one
   * fingerprint are the same failure; two different ones are two problems. */
  fingerprint: string;
  /** Written by the server and rendered verbatim, here and in whatever
   * channel eventually delivers it. An email and a screen must not be able
   * to describe the same failure differently. */
  title: string;
  body: string;
  actionLabel: string;
  actionHref: string;
  failed: number;
  warnings: number;
  failedCheckIds: string[];
  /** When the check that raised this ran — kept on the record, so an alert
   * read six weeks later still says what it said at the time. */
  detectedAt: string;
  raisedAt: string;
  acknowledgedAt: string | null;
  acknowledgedByFounderId: string | null;
  resolvedAt: string | null;
}

export interface AlertListQuery {
  status?: AlertStatus;
}

export function listAlerts(query: AlertListQuery = {}): Promise<AlertDto[]> {
  return request<AlertDto[]>('/alerts', { query: { status: query.status } });
}

/** Idempotent on the server — acknowledging an already-acknowledged alert
 * returns it unchanged rather than failing. Someone who taps "Seen" twice
 * has said the same true thing twice. */
export function acknowledgeAlert(id: string): Promise<AlertDto> {
  return request<AlertDto>(`/alerts/${id}/acknowledge`, { method: 'POST' });
}
