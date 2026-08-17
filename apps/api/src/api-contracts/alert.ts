import { z } from 'zod';
import { toIsoString } from './common.js';
import type { Alert, VerificationCheckOutcome } from '../services/alerting-service/types.js';

/**
 * Wire contract for alerting (FR-194).
 *
 * Self-contained for the same reason as `payment-calendar.ts` — several
 * workstreams are in `packages/shared` and `routes/shared-schemas.ts` at
 * once, and the Verification Report already set the precedent for a module
 * that declares its own shapes. Recorded as a known deviation.
 *
 * No money crosses this boundary and no figure is derived here. What does
 * cross is PROSE — `title` and `body` are the words a delivery channel
 * eventually sends, written once on the server so an email and a screen
 * can never describe the same failure differently.
 */

const IsoDateString = z.string();

export const AlertStatusSchema = z.enum(['OPEN', 'ACKNOWLEDGED', 'RESOLVED']);

export const AlertDtoSchema = z.object({
  id: z.string().uuid(),
  kind: z.literal('INTEGRITY_CHECK_FAILED'),
  severity: z.literal('CRITICAL'),
  status: AlertStatusSchema,
  /** The de-duplication key. Exposed so a client can tell "the same
   * failure again" from "a second, different failure" without being told,
   * and so the reason an alert did not re-fire is inspectable. */
  fingerprint: z.string(),
  title: z.string(),
  body: z.string(),
  actionLabel: z.string(),
  actionHref: z.string(),
  failed: z.number().int(),
  warnings: z.number().int(),
  failedCheckIds: z.array(z.string()),
  detectedAt: IsoDateString,
  raisedAt: IsoDateString,
  acknowledgedAt: IsoDateString.nullable(),
  acknowledgedByFounderId: z.string().uuid().nullable(),
  resolvedAt: IsoDateString.nullable(),
});

export const VerificationCheckOutcomeDtoSchema = z.object({
  booksAreSound: z.boolean(),
  raised: AlertDtoSchema.nullable(),
  /** Present and non-null when a failure was found that had already been
   * raised. A caller must be able to tell this apart from a clean run —
   * `booksAreSound: false, raised: null` alone would read as nothing
   * happening, which is the opposite of the truth. */
  alreadyKnown: AlertDtoSchema.nullable(),
  resolved: z.array(AlertDtoSchema),
});

export type AlertDto = z.infer<typeof AlertDtoSchema>;
export type VerificationCheckOutcomeDto = z.infer<typeof VerificationCheckOutcomeDtoSchema>;

export function toAlertDto(alert: Alert): AlertDto {
  return {
    id: alert.id,
    kind: alert.kind,
    severity: alert.severity,
    status: alert.status,
    fingerprint: alert.fingerprint,
    title: alert.title,
    body: alert.body,
    actionLabel: alert.actionLabel,
    actionHref: alert.actionHref,
    failed: alert.failed,
    warnings: alert.warnings,
    failedCheckIds: [...alert.failedCheckIds],
    detectedAt: alert.detectedAt,
    raisedAt: toIsoString(alert.raisedAt),
    acknowledgedAt: alert.acknowledgedAt ? toIsoString(alert.acknowledgedAt) : null,
    acknowledgedByFounderId: alert.acknowledgedByFounderId,
    resolvedAt: alert.resolvedAt ? toIsoString(alert.resolvedAt) : null,
  };
}

export function toVerificationCheckOutcomeDto(
  outcome: VerificationCheckOutcome,
): VerificationCheckOutcomeDto {
  return {
    booksAreSound: outcome.booksAreSound,
    raised: outcome.raised ? toAlertDto(outcome.raised) : null,
    alreadyKnown: outcome.alreadyKnown ? toAlertDto(outcome.alreadyKnown) : null,
    resolved: outcome.resolved.map(toAlertDto),
  };
}
