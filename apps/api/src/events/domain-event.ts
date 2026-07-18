/**
 * The universal domain-event envelope (Phase 1D Event Platform).
 *
 * Every event the system ever emits — regardless of which transport
 * eventually carries it (WebSocket today; email, push, webhooks, audit
 * streams, a broker later) — is this shape. Payloads are deliberately
 * MINIMAL notifications ("entry X was posted"), never data carriers:
 * clients always reload state through the REST API (Development
 * Specification §2.4 — realtime events are a signal to re-fetch, never a
 * source of truth), so nothing financial can ever be wrong in an event,
 * only late.
 */
export interface DomainEvent<TType extends string = string, TPayload = unknown> {
  /** UUIDv7, unique per event occurrence — the duplicate-suppression key. */
  eventId: string;
  eventType: TType;
  /** Server-assigned, ISO 8601 (Architecture AT-07: never client time). */
  occurredAt: string;
  /** The API request that caused this event, when one did (null for
   * CLI/startup/system-originated events — never fabricated). */
  requestId: string | null;
  correlationId: string | null;
  payload: TPayload;
  /** Free-form transport/diagnostic annotations. Never business data. */
  metadata: Record<string, unknown>;
}
